import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './lib/__tests__/helpers/green-enroll-fixture.mjs';

// JOV-17667 (2026-12-19): #28954 sat CLEAN for 33h after one native timeout and
// #29161 stayed parked after its lane-fix-conflict dequeues were cleared.
test('JOV-17667: the first native timeout and a cleared lane dequeue re-enroll an unchanged head', async () => {
  const at = ms => new Date(Date.now() - ms).toISOString();
  const removalEvent = (reason, actor, createdAt) => ({
    __typename: 'RemovedFromMergeQueueEvent',
    createdAt,
    reason,
    actor,
  });
  const queue = { __typename: 'Bot', login: 'github-merge-queue' };
  const lane = { __typename: 'Bot', login: 'jovie-bot' };
  const enqueued = async override =>
    (await fixture({ overrides: { 1: override }, eventName: 'push' })).mutations
      .length;
  // #28954: one checks_timed_out removal, 33h old, nothing else on the head.
  const timeout = removalEvent('checks_timed_out', queue, at(33 * 3_600_000));
  assert.equal(
    await enqueued({
      timelineItems: { nodes: [timeout] },
      breakerEvents: { nodes: [timeout] },
    }),
    1
  );
  // A head that already failed checks and then timed out still waits (#29069).
  const failed = removalEvent('failed_checks', queue, at(34 * 3_600_000));
  assert.equal(
    await enqueued({
      timelineItems: { nodes: [timeout] },
      breakerEvents: { nodes: [failed, timeout] },
    }),
    0
  );
  // #29161: two lane-fix-conflict dequeues plus a failed group spent the
  // re-enroll cap; the lane cleared lane-fix-conflict after the last one.
  const last = removalEvent('manual', lane, at(18 * 3_600_000));
  const history = [
    removalEvent('manual', lane, at(19 * 3_600_000)),
    removalEvent('failed_checks', queue, at(18.5 * 3_600_000)),
    last,
  ];
  const cleared = {
    timelineItems: { nodes: [last] },
    breakerEvents: { nodes: history },
  };
  assert.equal(await enqueued(cleared), 0);
  assert.equal(
    await enqueued({
      ...cleared,
      releases: {
        nodes: [
          {
            createdAt: at(17 * 3_600_000),
            label: { name: 'lane-fix-conflict' },
          },
        ],
      },
    }),
    1
  );
});
