import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { requiredChecksSettledGreen } from './pr-no-stall.mjs';

const NOW = Date.parse('2026-11-20T20:00:00Z');
const GREEN_ROLLUP = [
  { name: 'PR Ready', status: 'COMPLETED', conclusion: 'SUCCESS' },
  { name: 'Source Validation', status: 'COMPLETED', conclusion: 'SUCCESS' },
];

describe('open PR listing (JOV-13876)', () => {
  /**
   * Fake gh: 130 open PRs by default, recording every call.
   * @param {string[][]} calls
   * @param {(page: { totalCount: number, nodes: { labels: { pageInfo: { hasNextPage: boolean } } }[], pageInfo: { hasNextPage: boolean, endCursor: string } }, start: number) => { status: number, stdout?: string, stderr?: string } | null} [onPage]
   */
  function fakeGh(calls, onPage, count = 130) {
    const prs = Array.from({ length: count }, (_, i) => ({
      number: i + 1,
      isDraft: i % 2 === 1,
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'BLOCKED',
      headRefName: `cursor/pr-${i + 1}`,
      updatedAt: '2026-11-11T20:00:00Z',
      labels: {
        nodes: [{ name: 'lane-fix-red' }],
        pageInfo: { hasNextPage: false },
      },
    }));
    return (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'api' && args[1] === 'graphql') {
        const cursor = args.find(arg => arg.startsWith('cursor='))?.slice(7);
        const start = Number(cursor ?? 0);
        const size = Number(
          args.find(arg => arg.startsWith('first='))?.slice(6)
        );
        const end = start + size;
        const page = {
          totalCount: prs.length,
          nodes: prs.slice(start, end),
          pageInfo: { hasNextPage: end < prs.length, endCursor: String(end) },
        };
        const override = onPage?.(page, start);
        if (override) return override;
        return {
          status: 0,
          stdout: JSON.stringify({
            data: { repository: { pullRequests: page } },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'pr' && args[1] === 'view') {
        return {
          status: 0,
          stdout: JSON.stringify({ statusCheckRollup: GREEN_ROLLUP }),
          stderr: '',
        };
      }
      throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
    };
  }

  it('sees every open PR, not the first 100, and keeps the list call light', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const calls = [];
    const out = [];
    const write = process.stdout.write;
    process.stdout.write = chunk => (out.push(String(chunk)), true);
    try {
      assert.equal(main(['--json'], { run: fakeGh(calls), nowMs: NOW }), 0);
    } finally {
      process.stdout.write = write;
    }
    const report = JSON.parse(out.join(''));
    assert.equal(report.openCount, 130);
    const pages = calls.filter(c => c[1] === 'api' && c[2] === 'graphql');
    assert.deepEqual(
      pages.map(c => c.find(arg => arg.startsWith('cursor=')) ?? null),
      [null, 'cursor=50', 'cursor=100']
    );
    assert.ok(
      pages.every(
        page =>
          !page.join(' ').includes('statusCheckRollup') &&
          !page.join(' ').includes('mergeable') &&
          !page.join(' ').includes('mergeStateStatus')
      ),
      'list call must not ask for check rollups or computed mergeability fields'
    );
    // Idle ready PRs get their rollup one at a time, capped to the token budget.
    assert.equal(report.byClass['admission-deadlock'], 5);
    assert.equal(report.rollupSkipped, 60);
    assert.equal(calls.filter(c => c[2] === 'view').length, 5);
    assert.equal(calls.length, 8);
  });

  it('a failed rollup read fails closed for that PR only', async () => {
    const { listOpenPrs } = await import('./pr-no-stall-list.mjs');
    const calls = [];
    const base = fakeGh(calls);
    const run = (cmd, args) =>
      args[1] === 'view' && args[2] === '1'
        ? { status: 1, stdout: '', stderr: 'HTTP 504' }
        : base(cmd, args);
    const gh = runner => args => {
      const done = runner('gh', args);
      if (done.status !== 0) throw new Error(done.stderr);
      return JSON.parse(done.stdout);
    };
    const { prs, rollupErrors } = listOpenPrs(gh(run), {
      idleHours: 6,
      nowMs: NOW,
    });
    assert.equal(prs.length, 130);
    assert.equal(rollupErrors, 1);
    assert.equal(prs[0].statusCheckRollup, undefined);
    assert.equal(requiredChecksSettledGreen(prs[0]), false);
    assert.equal(requiredChecksSettledGreen(prs[2]), true);
    // Fresh heads are not read at all.
    const fresh = listOpenPrs(gh(fakeGh([])), { idleHours: 1000, nowMs: NOW });
    assert.equal(fresh.rollupSkipped, 0);
    assert.equal(fresh.prs.filter(pr => pr.statusCheckRollup).length, 0);
  });

  it('retries transient GitHub GraphQL 502/503/504 errors up to 3 attempts and fails fast on 4xx', async () => {
    const { runGhJsonWithRetry } = await import('./pr-no-stall-list.mjs');
    const sleeps = [];
    let attempts = 0;
    const recovered = runGhJsonWithRetry(['pr', 'list', '--state', 'open'], {
      sleep: ms => sleeps.push(ms),
      run: () => {
        attempts += 1;
        if (attempts < 3) {
          return {
            status: 1,
            stdout: '',
            stderr: 'HTTP 502: 502 Bad Gateway (graphql)',
          };
        }
        return { status: 0, stdout: '[{"number":42}]', stderr: '' };
      },
    });
    assert.equal(attempts, 3);
    assert.deepEqual(sleeps, [1500, 3000]);
    assert.deepEqual(recovered, [{ number: 42 }]);

    // Persistent 502 stops after 3 attempts and throws.
    let persistentCalls = 0;
    assert.throws(
      () =>
        runGhJsonWithRetry(['pr', 'list'], {
          sleep: () => {},
          run: () => {
            persistentCalls += 1;
            return {
              status: 1,
              stdout: '',
              stderr: 'HTTP 504 Gateway Timeout',
            };
          },
        }),
      /HTTP 504/
    );
    assert.equal(persistentCalls, 3);

    // 4xx/auth errors never retry.
    let authCalls = 0;
    const authSleeps = [];
    assert.throws(
      () =>
        runGhJsonWithRetry(['pr', 'list'], {
          sleep: ms => authSleeps.push(ms),
          run: () => {
            authCalls += 1;
            return { status: 1, stdout: '', stderr: 'HTTP 403 Forbidden' };
          },
        }),
      /HTTP 403/
    );
    assert.equal(authCalls, 1);
    assert.deepEqual(authSleeps, []);
  });

  it('retries only the failed page and stays inside the per-run request budget', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    let attempts = 0;
    const calls = [];
    const run = fakeGh(calls, (_page, start) =>
      start === 50 && attempts++ === 0
        ? { status: 1, stderr: 'HTTP 502: 502 Bad Gateway' }
        : null
    );
    const out = [];
    const write = process.stdout.write;
    process.stdout.write = chunk => (out.push(String(chunk)), true);
    try {
      assert.equal(main(['--json'], { run, nowMs: NOW, sleep: () => {} }), 0);
    } finally {
      process.stdout.write = write;
    }
    const report = JSON.parse(out.join(''));
    assert.equal(report.openCount, 130);
    assert.equal(report.inventory.status, 'complete');
    assert.deepEqual(
      calls
        .filter(c => c[2] === 'graphql')
        .map(c => c.find(arg => arg.startsWith('cursor=')) ?? null),
      [null, 'cursor=50', 'cursor=50', 'cursor=100']
    );
    assert.equal(calls.length, 8);
    assert.equal(report.byClass['admission-deadlock'], 4);
  });

  it('reports an incomplete inventory and refuses apply on persistent 504, corrupt pagination, or budget exhaustion', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const cases = [
      {
        count: 130,
        reason: 'page-read-failed',
        httpStatus: '504',
        onPage: (_page, start) =>
          start === 50
            ? { status: 1, stderr: 'HTTP 504 Gateway Timeout' }
            : null,
      },
      {
        count: 130,
        reason: 'invalid-page',
        onPage: (page, start) => {
          if (start === 50) page.pageInfo.endCursor = '50';
          return null;
        },
      },
      {
        count: 130,
        reason: 'invalid-page',
        onPage: (page, start) => {
          if (start === 100) page.nodes.pop();
          return null;
        },
      },
      {
        count: 130,
        reason: 'invalid-page',
        onPage: page => {
          page.nodes[0].labels.pageInfo.hasNextPage = true;
          return null;
        },
      },
      { count: 401, reason: 'read-budget-exhausted' },
    ];
    for (const { count, reason, httpStatus, onPage } of cases) {
      const calls = [];
      const out = [];
      const write = process.stdout.write;
      process.stdout.write = chunk => (out.push(String(chunk)), true);
      try {
        assert.equal(
          main(['--apply', '--json'], {
            run: fakeGh(calls, onPage, count),
            nowMs: NOW,
            sleep: () => {},
          }),
          1
        );
      } finally {
        process.stdout.write = write;
      }
      const report = JSON.parse(out.join(''));
      assert.equal(report.inventory.status, 'incomplete');
      assert.equal(report.inventory.reason, reason);
      assert.equal(report.inventory.githubReads, calls.length);
      assert.equal(report.inventory.httpStatus, httpStatus);
      assert.equal(report.openCount, null);
      assert.deepEqual(report.applied, []);
      assert.ok(calls.every(c => c[0] === 'gh' && c[2] === 'graphql'));
      assert.ok(calls.length <= 8);
      if (reason === 'page-read-failed') {
        assert.match(report.inventory.errorDetail, /HTTP 504/);
        assert.doesNotMatch(report.inventory.errorDetail, /pullRequests\(/);
      }
    }
  });

  it('hydrates mergeable and mergeStateStatus per candidate without querying them in bulk pages', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const calls = [];
    const node = (
      number,
      headRefName,
      updatedAt,
      labels,
      autoMergeRequest
    ) => ({
      number,
      title: `pr-${number}`,
      isDraft: false,
      headRefName,
      updatedAt,
      labels: {
        nodes: labels.map(name => ({ name })),
        pageInfo: { hasNextPage: false },
      },
      autoMergeRequest,
    });
    const listNodes = [
      node(
        101,
        'cursor/prod-fix',
        '2026-11-20T19:50:00Z',
        ['prod-blocking', 'lane-fix-red'],
        null
      ),
      node(
        102,
        'cursor/held',
        '2026-11-10T20:00:00Z',
        ['hold', 'lane-fix-red'],
        null
      ),
      node(103, 'cursor/auto-merge', '2026-11-10T20:00:00Z', [], {
        enabledAt: '2026-11-10T20:01:00Z',
      }),
      node(104, 'cursor/ready-unenrolled', '2026-11-10T20:00:00Z', [], null),
      node(
        105,
        'cursor/view-fail',
        '2026-11-10T20:00:00Z',
        ['lane-fix-red'],
        null
      ),
    ];
    const views = {
      101: {
        statusCheckRollup: GREEN_ROLLUP,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'BLOCKED',
      },
      104: {
        statusCheckRollup: GREEN_ROLLUP,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'CLEAN',
      },
    };
    const run = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'api' && args[1] === 'graphql') {
        return {
          status: 0,
          stdout: JSON.stringify({
            data: {
              repository: {
                pullRequests: {
                  totalCount: listNodes.length,
                  nodes: listNodes,
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          }),
          stderr: '',
        };
      }
      if (args[0] === 'pr' && args[1] === 'view') {
        assert.equal(
          args[args.indexOf('--json') + 1],
          'statusCheckRollup,mergeable,mergeStateStatus'
        );
        const num = Number(args[2]);
        if (num === 105)
          return { status: 1, stdout: '', stderr: 'HTTP 502 Bad Gateway' };
        return { status: 0, stdout: JSON.stringify(views[num]), stderr: '' };
      }
      throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
    };
    const out = [];
    const write = process.stdout.write;
    process.stdout.write = chunk => (out.push(String(chunk)), true);
    try {
      assert.equal(main(['--json'], { run, nowMs: NOW, sleep: () => {} }), 0);
    } finally {
      process.stdout.write = write;
    }
    const report = JSON.parse(out.join(''));
    const viewed = [
      ...new Set(calls.filter(c => c[2] === 'view').map(c => Number(c[3]))),
    ];
    assert.deepEqual(viewed, [101, 105, 104]);
    const byNumber = Object.fromEntries(report.rows.map(r => [r.number, r]));
    assert.equal(byNumber[101].class, 'prod-blocking-restack');
    assert.equal(byNumber[102].class, 'tim-or-hold');
    assert.equal(byNumber[103].class, 'ok-or-active');
    assert.equal(byNumber[104].class, 'ready-unenrolled');
    assert.equal(byNumber[105].class, 'ok-or-active');
    assert.equal(byNumber[105].mergeable, null);
    assert.equal(byNumber[105].checksGreen, false);
    assert.equal(report.rollupErrors, 1);
  });

  it('retries GraphQL timeout and Go transport errors, keeps 4xx/rate-limit fail-fast, and surfaces errorDetail', async () => {
    const { isTransientGhError, runGhJsonWithRetry } = await import(
      './pr-no-stall-list.mjs'
    );
    const { main } = await import('./pr-no-stall.mjs');

    for (const msg of [
      'gh: This may be the result of a timeout, or it could be a GitHub bug.',
      "gh: We couldn't respond to your request in time. Please try again.",
      'HTTP 500 Internal Server Error',
      'Post "https://example.invalid/graphql": net/http: TLS handshake timeout',
      'Post "https://example.invalid/graphql": read tcp 192.0.2.1:443: i/o timeout',
      'Post "https://example.invalid/graphql": unexpected EOF',
      'read tcp 192.0.2.1:443: connection reset by peer',
    ]) {
      assert.equal(isTransientGhError(msg), true, `expected transient: ${msg}`);
    }

    for (const msg of [
      'HTTP 401 Unauthorized',
      'HTTP 403 Forbidden',
      'HTTP 422 Unprocessable Entity',
      'API rate limit exceeded for installation',
    ]) {
      assert.equal(
        isTransientGhError(msg),
        false,
        `expected non-transient: ${msg}`
      );
    }

    let spawnAttempts = 0;
    const spawnRecovered = runGhJsonWithRetry(['api', 'graphql'], {
      sleep: () => {},
      run: () => {
        spawnAttempts += 1;
        if (spawnAttempts === 1) {
          return {
            status: null,
            stdout: '',
            stderr: '',
            error: new Error('spawnSync gh ETIMEDOUT'),
          };
        }
        return { status: 0, stdout: '{"ok":true}', stderr: '' };
      },
    });
    assert.equal(spawnAttempts, 2);
    assert.deepEqual(spawnRecovered, { ok: true });

    const out = [];
    const write = process.stdout.write;
    process.stdout.write = chunk => (out.push(String(chunk)), true);
    try {
      assert.equal(
        main(['--json'], {
          nowMs: NOW,
          sleep: () => {},
          run: () => ({
            status: 1,
            stdout: '',
            stderr:
              'gh: This may be the result of a timeout, or it could be a GitHub bug.',
          }),
        }),
        1
      );
    } finally {
      process.stdout.write = write;
    }
    const report = JSON.parse(out.join(''));
    assert.equal(report.inventory.status, 'incomplete');
    assert.equal(report.inventory.reason, 'page-read-failed');
    assert.equal(report.inventory.githubReads, 3);
    assert.equal(report.inventory.httpStatus, undefined);
    assert.match(report.inventory.errorDetail, /result of a timeout/);
    assert.doesNotMatch(report.inventory.errorDetail, /pullRequests\(/);
  });
});
