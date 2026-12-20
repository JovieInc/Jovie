import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, sha } from './lib/__tests__/helpers/green-enroll-fixture.mjs';

// JOV-17523: high/critical security PRs jump to the merge-queue front through
// the single Green Enroll site; medium/low and held PRs keep normal admission.
const stableQueueEntry = (
  number,
  position,
  state = 'AWAITING_CHECKS',
  secondsAgo = 60,
  labels = []
) => ({
  id: `MQE_${number}`,
  state,
  position,
  enqueuedAt: new Date(Date.now() - secondsAgo * 1000).toISOString(),
  pullRequest: { number, labels: { nodes: labels.map(name => ({ name })) } },
});

const securityLabels = (severity, extra = []) => ({
  pageInfo: { hasNextPage: false },
  nodes: ['security-fast-track', `security-severity:${severity}`, ...extra].map(
    name => ({ name })
  ),
});

test('JOV-17523: a high security PR jumps a young building head', async () => {
  const result = await fixture({
    overrides: { 1: { labels: securityLabels('high') } },
    queueEntries: [stableQueueEntry(31, 1, 'AWAITING_CHECKS', 60)],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha, jump: true }]);
});

test('JOV-17523: medium and low security PRs keep tail admission', async () => {
  for (const severity of ['medium', 'low']) {
    const result = await fixture({
      overrides: { 1: { labels: securityLabels(severity) } },
      queueEntries: [stableQueueEntry(31, 1, 'AWAITING_CHECKS', 1200)],
    });
    assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
  }
});

test('JOV-17523: a held security PR is not admitted', async () => {
  const result = await fixture({
    overrides: { 1: { labels: securityLabels('critical', ['hold']) } },
    queueEntries: [],
  });
  assert.deepEqual(result.mutations, []);
});

test('JOV-17523: a queued critical PR moves to the front once', async () => {
  const result = await fixture({
    overrides: {
      1: { labels: securityLabels('critical'), isInMergeQueue: true },
    },
    queueEntries: [
      stableQueueEntry(31, 1, 'AWAITING_CHECKS', 1200),
      stableQueueEntry(1, 2, 'QUEUED', 30, [
        'security-fast-track',
        'security-severity:critical',
      ]),
    ],
  });
  assert.deepEqual(result.mutations, [
    { id: 'MQE_1', dequeue: true },
    { id: 'PR_1', oid: sha, jump: true },
  ]);
});

test('JOV-17523: a queued security PR never re-jumps past another one', async () => {
  const result = await fixture({
    overrides: { 1: { labels: securityLabels('high'), isInMergeQueue: true } },
    queueEntries: [
      stableQueueEntry(31, 1, 'AWAITING_CHECKS', 1200, [
        'security-fast-track',
        'security-severity:critical',
      ]),
      stableQueueEntry(1, 2, 'QUEUED', 30, [
        'security-fast-track',
        'security-severity:high',
      ]),
    ],
  });
  assert.deepEqual(result.mutations, []);
});
