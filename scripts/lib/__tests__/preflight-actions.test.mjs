import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FakeClock } from '../../../packages/api-client/fake-provider.ts';
import {
  createGitHubActionsClient,
  githubRemote,
} from '../../../packages/api-client/github-actions.ts';
import { MemoryLedgerStore } from '../../../packages/api-client/store.ts';
import { verifyHostedPreflight } from '../preflight-actions.mjs';

const sha = 'expected-sha';
const tree = 'expected-tree';
const id = 42;
const artifact = { id: 86, name: 'preflight-evidence', expired: false };
const redirect = 'https://artifacts.example.test/signed';
const fixture = Buffer.from(
  'UEsDBBQAAAAAAAAAIQD0qMuxNAAAADQAAAANAAAAZXZpZGVuY2UuanNvbnsic2hhIjoiZXhwZWN0ZWQtc2hhIiwidHJlZSI6ImV4cGVjdGVkLXRyZWUiLCJyYyI6MH1QSwECFAMUAAAAAAAAACEA9KjLsTQAAAA0AAAADQAAAAAAAAAAAAAAgAEAAAAAZXZpZGVuY2UuanNvblBLBQYAAAAAAQABADsAAABfAAAAAAA=',
  'base64'
);

/** @param {{ maxWaitMs?: number, wantTree?: string }} [options] */
function fakeGitHub(respond, options = {}) {
  const { maxWaitMs, wantTree = tree } = options;
  const clock = new FakeClock();
  const calls = [];
  const log = [];
  const client = createGitHubActionsClient({
    base: 'https://api.example.test',
    repository: 'jovieinc/jovie',
    token: 'test-credential',
    store: new MemoryLedgerStore(),
    maxWaitMs,
    now: clock.read,
    sleep: clock.sleep,
    random: () => 0,
    log: () => {},
    fetch: async (url, init) => {
      const call = {
        path: url.pathname.split('/actions/').at(-1),
        query: url.searchParams,
        at: clock.read(),
        method: init.method ?? 'GET',
        headers: new Headers(init.headers),
        body: init.body,
      };
      calls.push(call);
      const count = calls.filter(item => item.path === call.path).length;
      const special = respond?.(call, count);
      if (special) return special;
      switch (call.path) {
        case 'workflows/preflight-remote.yml/dispatches':
          return Response.json({ workflow_run_id: id });
        case `runs/${id}`:
          return Response.json({
            id,
            status: 'completed',
            conclusion: 'success',
          });
        case `runs/${id}/artifacts`:
          return Response.json({ total_count: 1, artifacts: [artifact] });
        case 'artifacts/86/zip':
          return Response.redirect(redirect);
        case '/signed':
          return new Response(fixture);
        default:
          return new Response(null, { status: 404 });
      }
    },
  });
  return {
    calls,
    log,
    verify: () =>
      verifyHostedPreflight({
        client,
        sha,
        tree: wantTree,
        now: clock.read,
        sleep: clock.sleep,
        log: msg => log.push(msg),
      }),
  };
}

test('one dispatch, one status read, one receipt listing and one download API call on a fast run', async () => {
  const { calls, verify } = fakeGitHub();
  assert.equal(await verify(), 0);
  assert.deepEqual(
    calls.map(call => call.path),
    [
      'workflows/preflight-remote.yml/dispatches',
      'runs/42',
      'runs/42/artifacts',
      'artifacts/86/zip',
      '/signed',
    ]
  );
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body), {
    ref: 'main',
    inputs: { sha, tree },
    return_run_details: true,
  });
  assert.equal(calls[2].query.get('name'), artifact.name);
  assert.ok(calls[3].headers.has('authorization'));
  assert.ok(!calls[4].headers.has('authorization'));
});

test('primary 403 waits for the later of quota reset and Retry-After, then reads the same receipt', async () => {
  const { calls, verify } = fakeGitHub((call, count) => {
    if (call.path === 'runs/42/artifacts' && count === 1) {
      return Response.json(
        { message: 'API rate limit exceeded for installation ID 1' },
        {
          status: 403,
          headers: {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': String(call.at / 1000 + 15),
            'retry-after': '17',
          },
        }
      );
    }
  });
  assert.equal(await verify(), 0);
  const [first, second] = calls.filter(
    call => call.path === 'runs/42/artifacts'
  );
  assert.equal(second.at - first.at, 17_000);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('429 on ZIP download honors HTTP-date Retry-After without dispatching again', async () => {
  const { calls, verify } = fakeGitHub((call, count) => {
    if (call.path === 'artifacts/86/zip' && count === 1) {
      return new Response(null, {
        status: 429,
        headers: { 'retry-after': new Date(call.at + 5000).toUTCString() },
      });
    }
  });
  assert.equal(await verify(), 0);
  const [first, second] = calls.filter(call => call.path.endsWith('/zip'));
  assert.equal(second.at - first.at, 5000);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('a secondary 403 with no Retry-After backs off for at least a minute', async () => {
  const { calls, verify } = fakeGitHub((call, count) => {
    if (call.path === 'runs/42' && count === 1)
      return Response.json(
        { message: 'You have exceeded a secondary rate limit.' },
        { status: 403 }
      );
  });
  assert.equal(await verify(), 0);
  const [first, second] = calls.filter(call => call.path === 'runs/42');
  assert.equal(second.at - first.at, 60_000);
});

test('conditional run polls reuse the in-progress 304 representation but still require success and exact evidence', async () => {
  const { calls, verify } = fakeGitHub((call, count) => {
    if (call.path !== 'runs/42') return;
    if (count === 1)
      return Response.json(
        { id, status: 'in_progress' },
        { headers: { etag: '"pending"' } }
      );
    if (count === 2) return new Response(null, { status: 304 });
  });
  assert.equal(await verify(), 0);
  const [first, second, third] = calls.filter(call => call.path === 'runs/42');
  assert.equal(second.headers.get('if-none-match'), '"pending"');
  assert.equal(third.headers.get('if-none-match'), '"pending"');
  assert.equal(second.at - first.at, 8000);
  assert.equal(third.at - second.at, 16_000);
});

test('204 compatibility discovery is scoped to fresh workflow dispatches and the exact title', async () => {
  const { calls, verify } = fakeGitHub(call => {
    if (call.method === 'POST') return new Response(null, { status: 204 });
    if (call.path === 'workflows/preflight-remote.yml/runs')
      return Response.json({
        workflow_runs: [
          {
            id: 99,
            display_title: `wrong ${sha}`,
            status: 'completed',
            conclusion: 'success',
          },
          {
            id,
            display_title: `preflight ${sha}`,
            status: 'completed',
            conclusion: 'success',
          },
        ],
      });
  });
  assert.equal(await verify(), 0);
  const discovery = calls.find(call => call.path.endsWith('/runs'));
  assert.equal(discovery.query.get('event'), 'workflow_dispatch');
  assert.equal(discovery.query.get('branch'), 'main');
  assert.match(discovery.query.get('created'), /^>=/);
  assert.ok(!calls.some(call => call.path === 'runs/42'));
});

test('quota wait bound is cumulative across requests and defers instead of giving a red verdict', async () => {
  const { calls, log, verify } = fakeGitHub(
    (call, count) => {
      if (
        (call.path === 'runs/42' || call.path.endsWith('/artifacts')) &&
        count === 1
      )
        return new Response(null, {
          status: 429,
          headers: { 'retry-after': '8' },
        });
    },
    { maxWaitMs: 12_000 }
  );
  assert.equal(await verify(), 75);
  assert.equal(
    calls.filter(call => call.path.endsWith('/artifacts')).length,
    1
  );
  assert.match(log.at(-1), /github-quota-deferred.*not a code verdict/);
});

test('403 without rate-limit evidence, missing artifacts and a mismatched tree hard fail', async () => {
  const denied = fakeGitHub(call => {
    if (call.path === 'runs/42/artifacts')
      return new Response(null, { status: 403 });
  });
  assert.equal(await denied.verify(), 1);
  assert.match(denied.log.at(-1), /FAIL:.*HTTP 403/);
  assert.equal(
    denied.calls.filter(call => call.path.endsWith('/artifacts')).length,
    1
  );
  const missing = fakeGitHub(call => {
    if (call.path === 'runs/42/artifacts')
      return Response.json({ total_count: 0, artifacts: [] });
  });
  assert.equal(await missing.verify(), 1);
  assert.match(missing.log.at(-1), /missing or ambiguous hosted receipt/);
  const wrong = fakeGitHub(undefined, { wantTree: 'different-tree' });
  assert.equal(await wrong.verify(), 1);
  assert.match(wrong.log.at(-1), /invalid exact-commit receipt/);
});

test('uses the GitHub API for the same host and repository as the git origin', () => {
  assert.deepEqual(githubRemote('git@github.com:jovieinc/jovie.git'), {
    host: 'github.com',
    base: `https://api.${'github.com'}`,
    repository: 'jovieinc/jovie',
  });
  assert.deepEqual(githubRemote('https://git.capy.ai/JovieInc/Jovie.git'), {
    host: 'git.capy.ai',
    base: 'https://git.capy.ai/api/v3',
    repository: 'JovieInc/Jovie',
  });
});

test('hosted hook, dispatch and receipt code have no raw GitHub transports', () => {
  for (const file of [
    '../preflight-actions.mjs',
    '../../hooks/prepush-preflight.mjs',
    '../../preflight-remote.mjs',
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(
      source,
      /['"`]gh['"`]|\b(?:fetch|curl|wget|requestSync)\s*\(|(?:api\.github\.com|\/api\/v3\/repos)/,
      `${file}: route GitHub requests through packages/api-client`
    );
  }
});

test('existing github-script queue steps cannot grow new direct REST calls', () => {
  for (const [workflow, ceiling] of Object.entries({
    'merge-queue-green-enroll': 14,
    'merge-group-dead-run-sweep': 0,
    'merge-queue-ruleset-verify': 0,
    'auto-merge-base-guard': 0,
    'staging-controller': 0,
    'production-controller': 0,
    'production-controller-health': 0,
    'production-continuity': 0,
    'remediation-sweep': 0,
    'unstack-merged-parent': 0,
    'lane-fix-relay': 0,
  })) {
    const source = readFileSync(
      new URL(`../../../.github/workflows/${workflow}.yml`, import.meta.url),
      'utf8'
    );
    const direct = source.match(/\bgithub\s*\.\s*(?:rest\b|request\s*\()/g);
    assert.ok(
      (direct?.length ?? 0) <= ceiling,
      `${workflow}: route new REST requests through packages/api-client`
    );
  }
});
