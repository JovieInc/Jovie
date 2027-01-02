import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, sha } from './helpers/green-enroll-fixture.mjs';

// JOV-17672 queue isolation: lane nodes are timed against the real clock
// because the enroll script reads lane health at Date.now().
const laneNode = (number, path, extra = {}) => {
  const ago = hours => new Date(Date.now() - hours * 3_600_000).toISOString();
  const types = {
    added: 'AddedToMergeQueueEvent',
    removed: 'RemovedFromMergeQueueEvent',
  };
  return {
    number,
    state: 'OPEN',
    isDraft: false,
    isInMergeQueue: false,
    createdAt: ago(30),
    closedAt: null,
    mergedAt: null,
    changedFiles: 1,
    labels: { nodes: [] },
    files: { nodes: [{ path }] },
    commits: { nodes: [{ commit: { committedDate: ago(29) } }] },
    timelineItems: {
      nodes: (extra.events ?? []).map(([type, hours, reason]) => ({
        __typename: types[type],
        createdAt: ago(hours),
        ...(reason ? { reason } : {}),
      })),
    },
    ...extra.fields,
  };
};
const laneEjected = (number, path, hours) =>
  laneNode(number, path, {
    events: [
      ['added', hours + 0.5],
      ['removed', hours, 'FAILED_CHECKS'],
    ],
  });
const churningIos = [
  laneEjected(501, 'apps/ios/A.swift', 3),
  laneEjected(502, 'apps/ios/B.swift', 2),
  laneNode(503, 'apps/ios/C.swift', { fields: { isInMergeQueue: true } }),
];

test('a churning lane keeps one probe queued: its next green PR is held, not enqueued', async () => {
  const result = await fixture({
    laneSnapshot: {
      open: [...churningIos, laneNode(1, 'apps/ios/D.swift')],
      closed: [],
    },
  });
  assert.deepEqual(result.mutations, []);
  assert.deepEqual(result.laneReads, ['open', 'closed']);
  assert.ok(
    result.notices.some(n => /lane-churning: the ios lane/.test(n)),
    result.notices.join('\n')
  );
});

test('another lane is enqueued while ios churns', async () => {
  const result = await fixture({
    laneSnapshot: {
      open: [...churningIos, laneNode(1, 'apps/web/page.tsx')],
      closed: [],
    },
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('a ready head cannot bypass the budget while the older occupant can still land', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 29) });
  const file = 'apps/web/page.tsx';
  const open = [
    laneEjected(501, file, 3),
    laneNode(2, file, { fields: { createdAt: '2026-01-01T00:00:00Z' } }),
    laneNode(1, file),
    laneEjected(502, file, 2),
  ];
  const result = await fixture({ laneSnapshot: { open, closed: [] } });
  assert.deepEqual(result.mutations, []);
  assert.ok(
    result.notices.some(n => /lane-budget:/.test(n)),
    result.notices.join('\n')
  );
  open[1].labels.nodes.push({ name: 'hold' });
  const free = await fixture({ laneSnapshot: { open, closed: [] } });
  assert.deepEqual(free.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('an unreadable lane snapshot admits on the existing policy with one warning', async () => {
  const result = await fixture({
    laneSnapshot: { open: [laneNode(1, 'apps/ios/D.swift')], closed: null },
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});
