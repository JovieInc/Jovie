import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as rearm from '../../merge-group-victim-rearm.mjs';
import {
  DEFERRED_FAILURE_REASONS,
  deferredFailure,
  deferredRevisionFromReceipt,
  failureDeferralReceipt,
  failureDeferralStatus,
  heldRevisionFromReceipt,
  parseTrustedDeferralStatus,
  writeFailureDeferral,
} from '../merge-group-hold-receipts.mjs';
import { automaticEjectionReenrollment } from '../merge-queue-ejection-reenrollment.mjs';
import { fixture } from './helpers/green-enroll-fixture.mjs';

const repository = 'JovieInc/Jovie';
const head = '5fb80ec79b644be628e6857f735c009df81dd20c';
// Hold job stdout, run 49159416010 job 151224530055 (2026-12-13T20:25:13Z).
const skipped = {
  schema: 'jovie-merge-group-failure-hold/v1',
  repository,
  prNumber: 28504,
  sourceHeadSha: head,
  mergeGroupHeadSha: 'd84b3ece313656820609e38bd904faa9bc069268',
  workflowRunId: 49158504975,
  workflowRunAttempt: 1,
  classification: 'deterministic-source',
  skipped: true,
  reason: 'structural-source-unproven',
  statusWritten: false,
  dequeued: false,
  dequeueOutcome: 'not-attempted',
  autoMergeDisabled: false,
};
const front = (overrides = {}) => ({
  prNumber: 28504,
  headSha: head,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  isCrossRepository: false,
  labels: ['lane-fix-dequeued'],
  labelsTruncated: false,
  inQueue: false,
  autoMerge: false,
  mergeStateStatus: 'CLEAN',
  files: ['apps/web/components/example.tsx'],
  filesTruncated: false,
  statuses: [],
  statusesTruncated: false,
  ...overrides,
});
const plan = (deferredRevision, candidates = [front()], implicatedPaths) =>
  rearm.planVictimRearms({
    runId: 49158504975,
    implicatedPaths: implicatedPaths ?? [
      'apps/web/tests/structural/unrelated.test.ts',
    ],
    candidates,
    frontPr: 28504,
    frontFailureOwn: false,
    heldRevision: heldRevisionFromReceipt('', repository),
    deferredRevision,
    now: Date.parse('2026-12-13T20:25:30Z'),
  });

test('replays #28504: a deferred structural failure is not rearmed as a base-branch victim', () => {
  // The skipped run has no failure_receipt, so only the deferral names it.
  assert.equal(heldRevisionFromReceipt('', repository), null);
  assert.equal(plan(null)[0].action, 'rearm');
  assert.equal(plan(null)[0].classification, 'base-branch');
  const deferral = failureDeferralReceipt(skipped);
  assert.deepEqual(deferral, {
    schema: 'jovie-merge-group-failure-deferral/v1',
    repository,
    prNumber: 28504,
    sourceHeadSha: head,
    workflowRunId: 49158504975,
    workflowRunAttempt: 1,
    classification: 'deterministic-source',
    reason: 'structural-source-unproven',
  });
  const deferred = deferredRevisionFromReceipt(
    JSON.stringify(deferral),
    repository
  );
  assert.deepEqual(plan(deferred), [
    { action: 'skip', prNumber: 28504, reason: 'failure-deferred' },
  ]);
  const dequeue = {
    actor: 'github-merge-queue[bot]',
    atMs: Date.parse('2026-12-13T20:25:01Z'),
  };
  assert.equal(
    plan(null, [front({ dequeue })], [])[0].classification,
    'unattributed'
  );
  assert.deepEqual(plan(deferred, [front({ dequeue })], []), [
    { action: 'skip', prNumber: 28504, reason: 'failure-deferred' },
  ]);
});

test('a deferral binds one head and still yields to another-pr evidence', () => {
  const deferred = deferredRevisionFromReceipt(
    JSON.stringify(failureDeferralReceipt(skipped)),
    repository
  );
  const moved = 'c'.repeat(40);
  assert.equal(plan(deferred, [front({ headSha: moved })])[0].action, 'rearm');
  const group = [
    front(),
    front({
      prNumber: 28500,
      headSha: 'd'.repeat(40),
      files: ['apps/web/tests/structural/unrelated.test.ts'],
    }),
  ];
  const decisions = plan(deferred, group);
  assert.equal(decisions[0].action, 'rearm');
  assert.equal(decisions[0].classification, 'another-pr');
});

test('transient and covered skips emit no deferral', () => {
  assert.deepEqual(DEFERRED_FAILURE_REASONS, ['structural-source-unproven']);
  for (const result of [
    { ...skipped, reason: undefined, aheadEntryUnproven: true },
    { ...skipped, reason: undefined, coveredByLaterEntry: true },
    { ...skipped, reason: undefined, classification: 'transient-admission' },
    { ...skipped, skipped: false },
    { ...skipped, superseded: true, skipped: undefined, reason: undefined },
    { ...skipped, sourceHeadSha: 'abc' },
    { ...skipped, workflowRunId: 0 },
    { ...skipped, schema: 'other/v1' },
    null,
  ])
    assert.equal(failureDeferralReceipt(result), null);
});

test('only a trusted deferral for this repository names a revision', () => {
  const deferral = failureDeferralReceipt(skipped);
  for (const raw of [
    '',
    undefined,
    'not json',
    JSON.stringify({ ...deferral, repository: 'someone/else' }),
    JSON.stringify({
      ...deferral,
      schema: 'jovie-merge-group-failure-hold/v1',
    }),
    JSON.stringify({ ...deferral, reason: 'aheadEntryUnproven' }),
    JSON.stringify({ ...deferral, sourceHeadSha: 'abc' }),
    JSON.stringify({ ...deferral, prNumber: 0 }),
  ])
    assert.equal(deferredRevisionFromReceipt(raw, repository), null);
  assert.equal(rearm.heldRevisionFromReceipt, heldRevisionFromReceipt);
  assert.equal(rearm.deferredRevisionFromReceipt, deferredRevisionFromReceipt);
});

test('the hold job writes and persists the deferral only for a deferred result', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hold-receipts-'));
  try {
    const output = join(dir, 'out');
    const written = [];
    const writeStatus = async status => {
      written.push(status);
    };
    assert.equal(
      await writeFailureDeferral(
        { ...skipped, skipped: false },
        output,
        writeStatus
      ),
      null
    );
    assert.deepEqual(written, []);
    assert.throws(() => readFileSync(output, 'utf8'), /ENOENT/);
    assert.deepEqual(
      await writeFailureDeferral(skipped, output, writeStatus),
      failureDeferralReceipt(skipped)
    );
    assert.equal(
      readFileSync(output, 'utf8'),
      `failure_deferral=${JSON.stringify(failureDeferralReceipt(skipped))}\n`
    );
    assert.deepEqual(written, [
      {
        sha: head,
        context: 'jovie-queue-failure-deferral/v1',
        state: 'success',
        description:
          'deferred=structural-source-unproven;pr=28504;run=49158504975;try=1',
        targetUrl: 'https://github.com/JovieInc/Jovie/actions/runs/49158504975',
      },
    ]);
    const failing = async () => {
      throw new Error('HTTP 502');
    };
    assert.deepEqual(
      await writeFailureDeferral(skipped, '', failing),
      failureDeferralReceipt(skipped)
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const persisted = (overrides = {}) => {
  const status = failureDeferralStatus(failureDeferralReceipt(skipped));
  return {
    context: status.context,
    state: status.state,
    description: status.description,
    target_url: status.targetUrl,
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
    ...overrides,
  };
};

test('only a trusted, run-bound deferral status on the head defers it on a later wake', () => {
  assert.deepEqual(parseTrustedDeferralStatus(persisted(), repository), {
    prNumber: 28504,
    reason: 'structural-source-unproven',
    runId: 49158504975,
  });
  for (const status of [
    persisted({ creator: { type: 'User', login: 'jovie-bot' } }),
    persisted({ creator: { type: 'Bot', login: 'someone[bot]' } }),
    persisted({ state: 'failure' }),
    persisted({ context: 'jovie-queue-failure-hold/v1' }),
    persisted({
      target_url: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    }),
    persisted({
      description: 'deferred=aheadEntryUnproven;pr=28504;run=49158504975;try=1',
    }),
  ])
    assert.equal(parseTrustedDeferralStatus(status, repository), null);
  const at = { repository, prNumber: 28504, headSha: head };
  assert.equal(deferredFailure({ ...at, receipt: '', statuses: [] }), null);
  assert.equal(
    deferredFailure({ ...at, prNumber: 28500, statuses: [persisted()] }),
    null
  );
  assert.equal(
    deferredFailure({ ...at, statuses: [persisted()] })?.reason,
    'structural-source-unproven'
  );
  const receipt = JSON.stringify(failureDeferralReceipt(skipped));
  assert.equal(
    deferredFailure({ ...at, receipt, statuses: [] })?.headSha,
    head
  );
  assert.equal(
    deferredFailure({ ...at, receipt, headSha: 'c'.repeat(40), statuses: [] }),
    null
  );
});

test('replays #28706 @44b48289: ejection re-enroll refuses a deferred head after the dwell', () => {
  // Removed 2026-12-14T22:37:25Z, re-added 22:50:41Z by dispatch run 49412960107.
  const ejection = {
    removedUnchangedHead: true,
    automaticRemoval: true,
    humanDequeued: false,
    failureBeforeReenroll: 'allow',
    failure: { action: 'block', reason: 'removed-without-recovery-intent' },
    automaticRemovalsOnHead: 1,
    maxRemovals: 3,
    lastRemoval: '2026-12-14T22:37:25Z',
    dwellMs: 300_000,
    now: Date.parse('2026-12-14T22:50:41Z'),
  };
  assert.equal(automaticEjectionReenrollment(ejection), true);
  assert.equal(
    automaticEjectionReenrollment({ ...ejection, failureDeferred: true }),
    false
  );
});

test('the enroll job keeps a deferred, ejected head out on a later wake', async context => {
  context.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-12-14T22:50:41Z'),
  });
  const removal = {
    createdAt: '2026-12-14T22:40:41Z',
    reason: 'failed_checks',
    actor: { __typename: 'Bot', login: 'github-merge-queue[bot]' },
  };
  const deferral = persisted({
    description: 'deferred=structural-source-unproven;pr=1;run=456;try=1',
    target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
  });
  const run = statuses =>
    fixture({
      statuses,
      overrides: {
        1: {
          timelineItems: { nodes: [removal] },
          breakerEvents: {
            nodes: [{ ...removal, __typename: 'RemovedFromMergeQueueEvent' }],
          },
        },
      },
    });
  assert.equal((await run([])).mutations.length, 1);
  assert.deepEqual((await run([deferral])).mutations, []);
});

test('a blocking label added after the plan stops the enqueue (#28504 20:35:15Z)', async () => {
  const decision = {
    action: 'rearm',
    prNumber: 28504,
    headSha: head,
    classification: 'base-branch',
    n: 2,
    increment: true,
    runId: 49159521004,
  };
  const run = async current => {
    const calls = [];
    const applied = await rearm.applyVictimRearms([decision], {
      targetUrl: 'https://github.com/JovieInc/Jovie/actions/runs/49159521004',
      async readPullRequest() {
        return {
          nodeId: 'PR_x',
          headSha: head,
          mergeStateStatus: 'CLEAN',
          inQueue: false,
          autoMerge: false,
          labels: [],
          labelsTruncated: false,
          ...current,
        };
      },
      async writeStatus() {
        calls.push('status');
      },
      enable() {
        calls.push('enqueue');
      },
    });
    return { applied: applied.length, calls };
  };
  assert.deepEqual(await run({ labels: ['queue-poison'] }), {
    applied: 0,
    calls: [],
  });
  assert.deepEqual(await run({ labels: ['lane-fix-red'] }), {
    applied: 0,
    calls: [],
  });
  assert.deepEqual(await run({ labelsTruncated: true }), {
    applied: 0,
    calls: [],
  });
  assert.deepEqual(await run({ labels: ['lane-fix-dequeued'] }), {
    applied: 1,
    calls: ['enqueue', 'status'],
  });
});

test('the enroll workflow carries the deferral from the hold job to rearm and enroll', () => {
  const workflow = readFileSync(
    '.github/workflows/merge-queue-green-enroll.yml',
    'utf8'
  );
  assert.match(
    workflow,
    /failure_deferral: \$\{\{ steps\.failure-hold\.outputs\.failure_deferral \}\}/
  );
  assert.equal(
    workflow.match(
      /FAILURE_DEFERRAL_RECEIPT: \$\{\{ needs\.hold-failed-revision\.outputs\.failure_deferral \|\| '' \}\}/g
    )?.length,
    2
  );
  assert.match(workflow, /holdReceipts\.deferredFailure\(/);
  const lists = workflow
    .split('sparse-checkout: |')
    .slice(1)
    .map(block => block.split('sparse-checkout-cone-mode')[0]);
  const importers = lists.filter(list =>
    /scripts\/merge-group-(failure-hold|victim-rearm)\.mjs/.test(list)
  );
  assert.equal(importers.length, 3);
  for (const list of importers)
    assert.match(list, /scripts\/lib\/merge-group-hold-receipts\.mjs/);
});
