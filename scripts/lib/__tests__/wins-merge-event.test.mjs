import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueMeasurements, notifyLine, winStatus } from '../wins-ledger.mjs';
import { ingestWinsMergeEvent } from '../wins-merge-event.mjs';
import { listWinsFromStore } from '../wins-store.mjs';

const env = {
  SUMMER_STORE_URL: 'https://store.example',
  SUMMER_STORE_TOKEN: 'test',
};

const historicalWin = {
  action: 'closed',
  repository: { full_name: 'JovieInc/Jovie' },
  pull_request: {
    number: 23830,
    merged: true,
    merged_at: '2026-10-30T05:08:48Z',
    merge_commit_sha: '311c9544688f88bd84a3dacdb48981b1dd0acedb',
    title: 'fix(wins): write ledger metrics through formatBiomeJson',
    body: `## Win

- Claim: wins-ledger bot PRs pass Source Validation and merge instead of piling up unmerged
- Area: ci
- Theme: merge-throughput
- Metric: open bot/wins-ledger PRs red on Source Validation | count | lower | 9 | 0 | biome check at each bot head; the sole failing command was pnpm biome:check on docs/metrics/wins-weekly.json | node scripts/wins-ledger.mjs summary --write, then node scripts/wins-ledger.mjs rollup --write, then biome check docs/metrics/
- Verify: https://github.com/JovieInc/Jovie/actions/runs/41000490939
- Probe: Source Validation workflow runs on each bot head, count red PRs`,
  },
};

const pendingWin = {
  ...historicalWin,
  pull_request: {
    number: 28111,
    merged: true,
    merged_at: '2026-12-07T06:04:32Z',
    merge_commit_sha: '78e0efc11f0348182df5a9acc1b6f40955583616',
    title:
      'fix(ci): skip GitHub lineage calls when local Git can prove it (JOV-12717)',
    body: `## Win

- Claim: skip GitHub lineage calls when local Git can prove it (JOV-12717)
- Area: ci
- Theme: fix-ci-skip-github-lineage-calls-when-local-git-can-prove-it-jov-12717
- Metric: GitHub commits REST calls on the mirror-free equality replay | calls | lower | 1 | ? | workflow-contract fixture on exact base fdd04159 | same SHA with first-page fallback stub; candidate 0, hosted effect pending
- Verify: https://github.com/JovieInc/Jovie/pull/28111
- Probe: workflow-contract fixture count of commits REST calls on the hosted effect
- Pending: yes`,
  },
};

test('measured historical win is readable by the existing feed after duplicate and out-of-order delivery', async () => {
  const objects = new Map();
  /** @type {typeof fetch} */
  const store = async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.SUMMER_STORE_URL);
    if (url.pathname === '/v1/list') {
      return Response.json({
        blobs: [...objects].map(([pathname, body]) => ({ pathname, body })),
      });
    }
    assert.equal(options.method, 'PUT');
    assert.equal(url.searchParams.get('mode'), 'create');
    const path = url.searchParams.get('path');
    if (objects.has(path)) return new Response(null, { status: 409 });
    objects.set(path, options.body);
    return new Response(null, { status: 201 });
  };

  const first = await ingestWinsMergeEvent(historicalWin, env, store);
  assert.equal(first.outcome, 'recorded in store');
  assert.equal(
    first.eventKey,
    'jovieinc/jovie#23830@311c9544688f88bd84a3dacdb48981b1dd0acedb'
  );
  assert.deepEqual(await ingestWinsMergeEvent(historicalWin, env, store), {
    ...first,
    outcome: 'already recorded',
  });
  assert.deepEqual(
    await ingestWinsMergeEvent(
      { ...historicalWin, action: 'opened' },
      env,
      store
    ),
    { outcome: 'not-merged' }
  );
  const wins = await listWinsFromStore(env, store);
  assert.equal(wins.length, 1);
  assert.equal(winStatus(wins[0]), 'claimed');
  assert.equal(
    wins[0].prs[0].mergeSha,
    historicalWin.pull_request.merge_commit_sha
  );
  assert.match(wins[0].verifyLink, /41000490939$/);
});

test('#28111 is measurable later and cannot produce a win notification', async () => {
  /** @type {typeof fetch} */
  const store = async (_input, options) => {
    const win = JSON.parse(String(options.body));
    assert.equal(winStatus(win), 'pending-measure');
    assert.ok(!notifyLine(win));
    assert.equal(
      dueMeasurements([win], Date.parse('2026-12-09T00:00:00Z')).length,
      1
    );
    return new Response(null, { status: 201 });
  };
  assert.equal(
    (await ingestWinsMergeEvent(pendingWin, env, store)).outcome,
    'recorded in store'
  );
});

test('closed-unmerged, no-win, generated, and non-improving payloads do no I/O', async () => {
  const pr = historicalWin.pull_request;
  const cases = [
    [{ ...pr, merged: false }, 'not-merged'],
    [{ ...pr, body: '## Win\n\nn/a' }, 'no-win'],
    [
      { ...pr, title: 'chore(wins): record win from #23830' },
      'ledger-generated',
    ],
    [
      { ...pr, body: pr.body.replace('| 9 | 0 |', '| 9 | 9 |') },
      'no-measurement',
    ],
    [{ ...pr, body: pr.body.replace(/^- Metric:.*$/m, '') }, 'no-measurement'],
    [{ ...pr, body: undefined }, 'incomplete-event'],
    [{ ...pr, merge_commit_sha: null }, 'incomplete-event'],
  ];
  for (const [pull_request, outcome] of cases) {
    assert.deepEqual(
      await ingestWinsMergeEvent(
        { ...historicalWin, pull_request },
        env,
        async () => {
          assert.fail('unexpected network call');
        }
      ),
      { outcome }
    );
  }
});

test('a candidate reports a typed retryable error for missing or unavailable storage', async () => {
  await assert.rejects(
    ingestWinsMergeEvent(historicalWin, {}, async () => {
      assert.fail('unexpected network call');
    }),
    { code: 'wins-store-unavailable' }
  );
  await assert.rejects(
    ingestWinsMergeEvent(
      historicalWin,
      env,
      async () => new Response(null, { status: 503 })
    ),
    { code: 'wins-store-unavailable' }
  );
});
