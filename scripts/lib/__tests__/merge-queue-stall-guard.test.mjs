import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateMergeQueueStallGuard } from '../../merge-queue-stall-guard.mjs';

const NOW = Date.parse('2026-12-09T06:00:00.000Z');
const iso = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();

test('evaluateMergeQueueStallGuard breaches after 60 minutes with a non-empty queue', async () => {
  const body = {
    data: {
      repository: {
        mergeQueue: {
          entries: {
            totalCount: 2,
            nodes: [{ enqueuedAt: iso(70) }],
          },
        },
        pullRequests: {
          nodes: [{ mergedAt: iso(90) }],
        },
      },
    },
  };
  const { breached, row } = await evaluateMergeQueueStallGuard({
    token: 't',
    nowMs: NOW,
    apiUrl: 'https://api.example.com',
    fetchImpl: /** @type {typeof fetch} */ (
      async url => {
        if (String(url).includes('/graphql'))
          return {
            status: 200,
            ok: true,
            async json() {
              return body;
            },
          };
        throw new Error(`unexpected fetch ${url}`);
      }
    ),
  });
  assert.equal(breached, true);
  assert.equal(row.status, 'stale');
  assert.equal(row.budgetMinutes, 60);
});

test('evaluateMergeQueueStallGuard passes when the queue is empty', async () => {
  const body = {
    data: {
      repository: {
        mergeQueue: { entries: { totalCount: 0, nodes: [] } },
        pullRequests: { nodes: [{ mergedAt: iso(300) }] },
      },
    },
  };
  const { breached } = await evaluateMergeQueueStallGuard({
    token: 't',
    nowMs: NOW,
    apiUrl: 'https://api.example.com',
    fetchImpl: /** @type {typeof fetch} */ (
      async () => ({
        status: 200,
        ok: true,
        async json() {
          return body;
        },
      })
    ),
  });
  assert.equal(breached, false);
});
