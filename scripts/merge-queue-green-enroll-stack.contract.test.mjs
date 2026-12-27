import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import {
  candidate,
  current,
  fixture,
  greenSourceChecks,
  sha,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';

// Keep the API client's request ledger off this machine's disk.
process.env.JOVIE_API_STATE = 'memory';

// The clock stands still, so commit ages never depend on when this runs.
const NOW = Date.parse('2026-12-26T12:00:00Z');
before(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
after(() => mock.timers.reset());

const enqueue = { id: 'PR_1', oid: sha };

test('JOV-17568: a green stack root without a native link enrolls directly', async () => {
  const result = await fixture();
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
});

test('JOV-17568: a root with a native link is unlinked once, then enrolls', async () => {
  const result = await fixture({ stackNumber: 42 });
  assert.deepEqual(result.unstacks, [42]);
  assert.deepEqual(result.mutations, [enqueue, enqueue]);
  assert.deepEqual(result.warnings, []);
  assert.ok(result.notices.some(line => /ENQUEUED #1 /.test(line)));
});

test('JOV-17568: children stay out until they are ready on main', async () => {
  for (const child of [
    { isDraft: true, baseRefName: 'feat/root' },
    { isDraft: false, baseRefName: 'feat/root' },
    { isDraft: true, baseRefName: 'main' },
  ]) {
    const result = await fixture({
      roster: [candidate(1), candidate(2)],
      overrides: { 2: child },
      stackNumber: 42,
    });
    assert.deepEqual(result.mutations, [enqueue, enqueue]);
    assert.equal(result.unstacks.length, 1);
  }
});

test('JOV-17568: a held or parked root keeps its link and stays out', async () => {
  for (const held of [
    { isDraft: true },
    {
      labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'hold' }] },
    },
  ]) {
    const result = await fixture({ stackNumber: 42, overrides: { 1: held } });
    assert.deepEqual(result.mutations, []);
    assert.deepEqual(result.unstacks, []);
  }
});

test('JOV-17568: a root that changes after the refusal is not unlinked', async () => {
  const effects = {};
  const result = await fixture({
    stackNumber: 42,
    effectSink: effects,
    readCurrentSnapshot: number => ({
      ...current(number),
      isDraft: effects.mutations.length > 0,
    }),
  });
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
});

test('JOV-17568: other refusals and a failed unlink are reported, not retried', async () => {
  const other = await fixture({ mutationError: new Error('head changed') });
  assert.deepEqual(other.mutations, [enqueue]);
  assert.deepEqual(other.unstacks, []);

  const locked = await fixture({
    stackNumber: 42,
    unstackStatus: 422,
  });
  assert.deepEqual(locked.mutations, [enqueue]);
  assert.equal(locked.unstacks.length, 1);
  assert.match(locked.warnings[0], /#1 stack link not removed: .*HTTP 422/);
  assert.match(locked.warnings[1], /#1 not enqueued: .*part of a stack/s);
});

const park = 'Work.\n\n<!-- jovie-auto-ready: park -->\n';
const parkHeld = result =>
  assert.ok(
    result.receipts.some(
      row => row.decision === 'held' && row.reason === 'park-marker'
    )
  );

test('JOV-17568: a ready PR with the park marker stays out and keeps its link', async () => {
  for (const stackNumber of [undefined, 42]) {
    for (const eventName of ['workflow_dispatch', 'push']) {
      const result = await fixture({
        stackNumber,
        eventName,
        overrides: { 1: { body: park } },
      });
      assert.deepEqual(result.mutations, []);
      assert.deepEqual(result.unstacks, []);
      parkHeld(result);
    }
  }
});

test('JOV-17568: a park added between reads stops the next queue step', async () => {
  const beforeEnqueue = await fixture({ readPark: () => park });
  assert.deepEqual(beforeEnqueue.mutations, []);
  parkHeld(beforeEnqueue);

  for (const step of ['mutations', 'unstacks']) {
    const effects = {};
    const result = await fixture({
      stackNumber: 42,
      effectSink: effects,
      readCurrentSnapshot: number => ({
        ...current(number),
        body: effects[step].length > 0 ? park : '',
      }),
    });
    assert.deepEqual(result.mutations, [enqueue]);
    assert.equal(result.unstacks.length, step === 'unstacks' ? 1 : 0);
    parkHeld(result);
  }
});

test('JOV-17568: a queued priority PR with the park marker is never re-queued', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const result = await fixture({
    env: { COMPOUNDING_JUMP: 'true' },
    overrides: { 1: { labels, isInMergeQueue: true, body: park } },
    queueEntries: [
      {
        id: 'MQE_1',
        state: 'QUEUED',
        position: 2,
        enqueuedAt: '2026-12-01T00:00:00Z',
        pullRequest: { number: 1, labels: labels },
      },
    ],
  });
  assert.deepEqual(result.mutations, []);
});

test('JOV-17568: a PR whose park is removed enrolls normally', async () => {
  for (const body of ['Work.', '<!-- jovie-auto-ready: on-green -->']) {
    const result = await fixture({
      overrides: { 1: { body } },
      readPark: () => body,
    });
    assert.deepEqual(result.mutations, [enqueue]);
  }
});

const layerSha = 'd'.repeat(40);
const topSha = 'e'.repeat(40);
const stackOf = (...shas) =>
  [sha, ...shas].map((head, index) => ({ number: index + 1, sha: head }));
const layerPr = (head, extra = {}) => ({
  headRefOid: head,
  baseRefName: 'feat/below',
  isDraft: true,
  mergeStateStatus: 'DRAFT',
  commits: {
    nodes: [{ commit: { committedDate: new Date(NOW).toISOString() } }],
  },
  ...extra,
});
const evidence =
  (states = {}) =>
  (_after, head) => ({
    oid: head,
    statusCheckRollup: {
      contexts: {
        nodes: greenSourceChecks.map(check =>
          check.name === 'PR Ready' && states[head]
            ? { ...check, ...states[head] }
            : check
        ),
        totalCount: greenSourceChecks.length,
        pageInfo: { hasNextPage: false },
      },
    },
  });
const accepted = [202, { status: 'pending', details: { uuid: 'u-1' } }];
const queued = [200, { status: 'enqueued' }];
const linked = (options = {}) =>
  fixture({
    stackNumber: 42,
    stackLayers: stackOf(layerSha, topSha),
    overrides: { 2: layerPr(layerSha), 3: layerPr(topSha) },
    readSourceEvidence: evidence(),
    env: { RECHECK_TOKEN: 'ghs_test' },
    ...options,
  });

test('JOV-17568: a green stack enters the queue whole, once', async () => {
  const result = await linked({ stackMerge: [accepted, queued] });
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.stackMerges, [
    { path: 'pulls/3/merge-async', sha: topSha, merge_action: 'merge_queue' },
    'pulls/3/merge-async/u-1',
  ]);
  assert.deepEqual(result.draftChanges, [
    'PR_2:markPullRequestReady',
    'PR_3:markPullRequestReady',
  ]);
  assert.deepEqual(result.unstacks, []);
  assert.ok(
    result.receipts.some(
      row => row.decision === 'enqueued' && /layers=1,2,3/.test(row.reason)
    )
  );
});

test('JOV-17568: a refused stack returns to drafts and lands its root alone', async () => {
  const result = await linked({
    stackMerge: [
      accepted,
      [
        200,
        {
          status: 'failed',
          details: { message: 'Enqueuer is not authorized to merge.' },
        },
      ],
    ],
  });
  assert.deepEqual(result.draftChanges, [
    'PR_2:markPullRequestReady',
    'PR_3:markPullRequestReady',
    'PR_2:convertPullRequestToDraft',
    'PR_3:convertPullRequestToDraft',
  ]);
  assert.deepEqual(result.unstacks, [42]);
  assert.deepEqual(result.mutations, [enqueue, enqueue]);
  assert.ok(result.notices.some(line => /not authorized to merge/.test(line)));
});

test('JOV-17568: an answer that never settles is not queued a second time', async () => {
  const result = await linked({
    stackMerge: [accepted, ...Array.from({ length: 40 }, () => accepted)],
  });
  assert.deepEqual(result.mutations, [enqueue]);
  assert.deepEqual(result.unstacks, []);
  assert.deepEqual(result.draftChanges.length, 2);
});

test('JOV-17568: a red layer stops the stack below it', async () => {
  const result = await linked({
    readSourceEvidence: evidence({ [topSha]: { conclusion: 'FAILURE' } }),
    stackMerge: [queued],
  });
  assert.equal(result.stackMerges[0].path, 'pulls/2/merge-async');
  assert.deepEqual(result.draftChanges, ['PR_2:markPullRequestReady']);
});

test('JOV-17568: held or parked layers never land with the stack', async () => {
  const hold = {
    labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'hold' }] },
  };
  for (const extra of [
    hold,
    { body: '<!-- jovie-auto-ready: park -->' },
    { headRefOid: 'f'.repeat(40) },
    { mergeable: 'CONFLICTING' },
  ]) {
    const result = await linked({
      overrides: { 2: layerPr(layerSha, extra), 3: layerPr(topSha) },
    });
    assert.deepEqual(result.stackMerges, []);
    assert.deepEqual(result.draftChanges, []);
    assert.deepEqual(result.unstacks, [42]);
    assert.deepEqual(result.mutations, [enqueue, enqueue]);
  }
});

test('JOV-17568: running checks hold the stack together for an hour at most', async () => {
  const running = evidence({
    [layerSha]: { status: 'IN_PROGRESS', conclusion: null },
  });
  const waiting = await linked({ readSourceEvidence: running });
  assert.deepEqual(waiting.mutations, [enqueue]);
  assert.deepEqual(waiting.unstacks, []);
  assert.ok(
    waiting.receipts.some(row => row.reason.startsWith('stack-waiting:#2'))
  );

  const old = new Date(NOW - 2 * 60 * 60 * 1000).toISOString();
  const stuck = await linked({
    readSourceEvidence: running,
    overrides: {
      2: layerPr(layerSha, {
        commits: { nodes: [{ commit: { committedDate: old } }] },
      }),
      3: layerPr(topSha),
    },
  });
  assert.deepEqual(stuck.unstacks, [42]);
  assert.deepEqual(stuck.mutations, [enqueue, enqueue]);
});

test('JOV-17568: a green layer wakes its root', async () => {
  const layer = {
    base: { ref: 'feat/below' },
    head: {
      sha: topSha,
      ref: 'feat/top',
      repo: { full_name: 'JovieInc/Jovie' },
    },
    stack: { number: 42, base: { ref: 'main' } },
  };
  const checksDone = pull_requests => ({
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        event: 'pull_request',
        conclusion: 'success',
        head_sha: topSha,
        head_branch: 'feat/top',
        pull_requests,
      },
    },
  });
  const unnamed = checksDone([]);
  unnamed.payload.workflow_run.head_sha = sha;
  for (const wake of [
    { env: { DISPATCH_PR_NUMBER: '3', RECHECK_TOKEN: 'ghs_test' } },
    checksDone([{ number: 3, base: { ref: 'feat/below' } }]),
    // GitHub sometimes leaves the pull request out of the event.
    {
      ...unnamed,
      associatedPages: [
        {
          ...layer,
          number: 3,
          state: 'open',
          head: { ...layer.head, sha },
        },
      ],
    },
  ]) {
    const result = await linked({
      ...wake,
      livePulls: { 3: layer },
      stackMerge: [queued],
    });
    assert.deepEqual(result.gets, [3, 1]);
    assert.equal(result.stackMerges[0].path, 'pulls/3/merge-async');
  }
});
