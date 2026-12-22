import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'vitest';
import { ApiError } from '../../../packages/api-client/client.ts';
import { classify, sla, toSlaPr } from '../../security-pr-lane.mjs';

const quiet = { log() {}, warn() {}, error() {} };
const response = (body, status = 200) => ({ status, json: () => body });
/**
 * A fake api-client GitHub that records every call.
 * @param {{
 *   rest?: (method: string, path: string, body?: unknown) => { status: number; json: () => unknown };
 *   graphql?: (query: string, variables?: Record<string, unknown>) => unknown;
 * }} [handlers]
 */
function fakeGitHub({
  rest = (_method, _path, _body) => response({}),
  graphql = (_query, _variables) => ({}),
} = {}) {
  /** @type {Array<Record<string, any>>} */
  const calls = [];
  return {
    calls,
    rest: async (method, path, body, options) => {
      calls.push({ method, path, body, priority: options?.priority });
      return rest(method, path, body);
    },
    graphql: async (query, variables, options) => {
      calls.push({ query, variables, priority: options?.priority });
      return graphql(query, variables);
    },
  };
}

function harness(pr) {
  const dir = mkdtempSync(join(tmpdir(), 'security-pr-lane-'));
  const eventPath = join(dir, 'event.json');
  const outputPath = join(dir, 'output');
  writeFileSync(eventPath, JSON.stringify({ pull_request: pr }));
  writeFileSync(outputPath, '');
  return {
    env: {
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_OUTPUT: outputPath,
      GITHUB_REPOSITORY: 'JovieInc/Jovie',
    },
    output: () => readFileSync(outputPath, 'utf8'),
  };
}

const basePr = extra => ({
  number: 29201,
  state: 'open',
  title: 'deps-dev(deps-dev): bump vite from 8.3.7 to 8.3.8',
  body: 'Bumps [vite](https://github.com/vitejs/vite) from 8.3.7 to 8.3.8.',
  user: { login: 'dependabot[bot]' },
  head: {
    ref: 'dependabot/npm_and_yarn/vite-8.3.8',
    repo: { full_name: 'JovieInc/Jovie' },
  },
  labels: [{ name: 'security-severity:low' }],
  ...extra,
});

describe('classify', () => {
  test('labels a Dependabot fix from alert severity and asks for a Green Enroll wake', async () => {
    const alertsClient = fakeGitHub({
      rest: () =>
        response([
          {
            state: 'open',
            security_advisory: {
              ghsa_id: 'GHSA-2222-3333-4444',
              severity: 'high',
            },
            security_vulnerability: {
              package: { name: 'vite' },
              first_patched_version: { identifier: '8.3.8' },
            },
          },
        ]),
    });
    const github = fakeGitHub();
    const { env, output } = harness(basePr());
    const result = await classify({ env, github, alertsClient, log: quiet });
    assert.equal(result.classification.severity, 'high');
    assert.deepEqual(
      alertsClient.calls.map(call => [call.method, call.path]),
      [
        [
          'GET',
          '/repos/JovieInc/Jovie/dependabot/alerts?state=open&per_page=100&page=1',
        ],
      ]
    );
    assert.deepEqual(github.calls, [
      {
        method: 'POST',
        path: '/repos/JovieInc/Jovie/issues/29201/labels',
        body: { labels: ['security-fast-track', 'security-severity:high'] },
        priority: 'merge',
      },
      {
        method: 'DELETE',
        path: '/repos/JovieInc/Jovie/issues/29201/labels/security-severity%3Alow',
        body: undefined,
        priority: 'merge',
      },
    ]);
    assert.match(output(), /severity=high\njump=true\n/);
  });

  test('unreadable alerts still classify, without jumping a Dependabot bump', async () => {
    const alertsClient = fakeGitHub({
      rest: () => response({ message: 'Resource not accessible' }, 403),
    });
    const { env, output } = harness(basePr({ labels: [] }));
    const result = await classify({
      env,
      github: fakeGitHub(),
      alertsClient,
      log: quiet,
    });
    assert.equal(result.classification.severity, 'low');
    assert.match(output(), /jump=false/);
  });

  test('a failed label write fails the run', async () => {
    const github = fakeGitHub({ rest: () => response({}, 422) });
    const { env } = harness(basePr());
    await assert.rejects(
      classify({ env, github, alertsClient: null, log: quiet }),
      /HTTP 422/
    );
  });

  test('ignores non-security, closed and fork PRs without API calls', async () => {
    const github = fakeGitHub();
    const alertsClient = fakeGitHub();
    for (const pr of [
      basePr({
        title: 'feat: page',
        body: '',
        user: { login: 'itstimwhite' },
        head: { ref: 'feat/x', repo: { full_name: 'JovieInc/Jovie' } },
      }),
      basePr({ state: 'closed' }),
      basePr({ head: { ref: 'x', repo: { full_name: 'someone/fork' } } }),
    ]) {
      const { env } = harness(pr);
      const result = await classify({ env, github, alertsClient, log: quiet });
      assert.notEqual(result.classification?.inLane, true);
    }
    assert.equal(github.calls.length + alertsClient.calls.length, 0);
  });

  test('a Codex Security PR is high and needs no alert read', async () => {
    const github = fakeGitHub();
    const { env, output } = harness(
      basePr({
        title:
          '[Codex Security] Authenticated users can create unbounded blobs',
        body: '',
        user: { login: 'itstimwhite' },
        head: {
          ref: 'codex-security/arp_1',
          repo: { full_name: 'JovieInc/Jovie' },
        },
        labels: [],
      })
    );
    const result = await classify({
      env,
      github,
      alertsClient: fakeGitHub({ rest: () => response([]) }),
      log: quiet,
    });
    assert.equal(result.classification.severity, 'high');
    assert.equal(github.calls.length, 1);
    assert.match(output(), /jump=true/);
  });
});

describe('sla', () => {
  const now = Date.parse('2026-12-18T18:00:00Z');
  const node = (number, minutes, extra = {}) => ({
    number,
    title: `fix(security): ${number}`,
    isDraft: false,
    headRefName: `fix/${number}`,
    mergeStateStatus: 'CLEAN',
    isInMergeQueue: false,
    labels: {
      nodes: [
        { name: 'security-fast-track' },
        { name: 'security-severity:critical' },
      ],
    },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: {
                nodes: [
                  {
                    __typename: 'CheckRun',
                    status: 'COMPLETED',
                    conclusion: 'SUCCESS',
                    completedAt: new Date(now - minutes * 60_000).toISOString(),
                  },
                ],
              },
            },
          },
        },
      ],
    },
    ...extra,
  });

  test('one GraphQL search finds the breach', async () => {
    const github = fakeGitHub({
      graphql: () => ({ search: { nodes: [node(1, 61), node(2, 10)] } }),
    });
    const { env } = harness(basePr());
    const result = await sla({ env, github, log: quiet, nowMs: now });
    assert.equal(github.calls.length, 1);
    assert.equal(
      github.calls[0].variables.q,
      'repo:JovieInc/Jovie is:pr is:open label:security-fast-track'
    );
    assert.equal(github.calls[0].priority, 'report');
    assert.deepEqual(
      result.breaches.map(row => row.number),
      [1]
    );
  });

  test('a quota denial defers instead of deciding', async () => {
    const github = fakeGitHub({
      graphql: () => {
        throw new ApiError('exhausted', 'github', 'POST /graphql primary', {
          status: 403,
          failure: 'primary',
        });
      },
    });
    const { env } = harness(basePr());
    const result = await sla({ env, github, log: quiet, nowMs: now });
    assert.deepEqual(result, { deferred: true, breaches: [] });
  });

  test('other failures stay loud', async () => {
    const github = fakeGitHub({
      graphql: () => {
        throw new Error('GitHub GraphQL: boom');
      },
    });
    const { env } = harness(basePr());
    await assert.rejects(sla({ env, github, log: quiet, nowMs: now }), /boom/);
  });

  test('flattens the rollup', () => {
    assert.equal(toSlaPr(node(3, 5)).contexts.length, 1);
    assert.deepEqual(
      toSlaPr({ number: 4, commits: { nodes: [] } }).contexts,
      []
    );
  });
});
