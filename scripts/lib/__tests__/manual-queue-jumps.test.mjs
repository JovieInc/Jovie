// ci-lane: script-contract-vitest
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  readManualQueueJumps,
  summarizeManualQueueJumps,
} from '../manual-queue-jumps.mjs';

const now = Date.parse('2026-11-29T12:00:00Z');
const minutesAgo = minutes => new Date(now - minutes * 60_000).toISOString();
const appSlug = 'jovie-ci-lane';
const entry = (position, minutes, enqueuer) => ({
  id: 'entry-' + position,
  position,
  enqueuedAt: minutesAgo(minutes),
  enqueuer,
  pullRequest: { number: 100 + position },
});

test('detects newer non-workflow entries across pages and excludes ties and app entries', async () => {
  const bot = { __typename: 'Bot', login: appSlug };
  const human = { __typename: 'User', login: appSlug };
  const entries = [
    entry(1, 10, human),
    entry(2, 5, bot),
    entry(3, 25, human),
    entry(4, 25, null),
  ];
  const jumps = await readManualQueueJumps(
    async (_, { cursor }) => ({
      repository: {
        mergeQueue: {
          entries: {
            nodes: cursor ? entries.slice(2) : entries.slice(0, 2),
            pageInfo: { hasNextPage: !cursor, endCursor: 'next' },
          },
        },
      },
    }),
    { owner: 'JovieInc', repo: 'Jovie', appSlug }
  );
  assert.equal(jumps.length, 1);
  assert.equal(jumps[0].prNumber, 101);
  assert.equal(jumps[0].displacedPrNumber, 104);
});

test('rejects incomplete queue snapshots instead of reporting a clean sample', async () => {
  await assert.rejects(
    readManualQueueJumps(async () => ({ repository: { mergeQueue: null } }), {
      owner: 'JovieInc',
      repo: 'Jovie',
      appSlug,
    }),
    /snapshot unavailable/
  );
});

test('deduplicates repeated observations and preserves earlier positive hours', () => {
  const jump = { entryId: 'entry-1' };
  const receipts = [
    { observedAt: minutesAgo(2), jumps: [jump] },
    { observedAt: minutesAgo(65), jumps: [jump, { entryId: 'entry-2' }] },
    { observedAt: minutesAgo(3), jumps: [{ entryId: 'entry-3' }] },
  ];
  assert.deepEqual(summarizeManualQueueJumps(receipts, now), {
    manual_queue_jumps_per_hour: 1,
    peakHourlyCount24h: 2,
  });
  assert.equal(summarizeManualQueueJumps([], now).peakHourlyCount24h, 0);
  assert.equal(summarizeManualQueueJumps(null, now), null);
});
