import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeLiveQueueEntriesPage } from '../merge-group-admission.mjs';

const entry = (number, headRefName, baseRefName) => ({
  id: `MQE_${number}`,
  enqueuedAt: '2026-12-26T00:00:00Z',
  enqueuer: { __typename: 'User', login: 'itstimwhite' },
  baseCommit: { oid: 'a'.repeat(40) },
  headCommit: { oid: 'b'.repeat(40) },
  position: number,
  state: 'AWAITING_CHECKS',
  pullRequest: {
    number,
    headRefOid: 'c'.repeat(40),
    headRefName,
    baseRefName,
  },
});
const page = (...nodes) =>
  normalizeLiveQueueEntriesPage({
    data: {
      repository: {
        mergeQueue: {
          entries: { nodes, pageInfo: { hasNextPage: false, endCursor: null } },
        },
      },
    },
  });

test('JOV-17568: a stacked entry is admitted with the layer below it', () => {
  assert.doesNotThrow(() =>
    page(entry(1, 'feat/1', 'main'), entry(2, 'feat/2', 'feat/1'))
  );
});

test('JOV-17568: an entry on a branch nobody queued is refused', () => {
  assert.throws(() => page(entry(2, 'feat/2', 'feat/1')), /is not main/);
  assert.throws(() => page(entry(2, undefined, undefined)), /is not main/);
});
