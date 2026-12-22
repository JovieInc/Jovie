// @ts-nocheck Test doubles use partial Response mocks.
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
    fetchImpl: async url => {
      if (String(url).includes('/graphql'))
        return {
          status: 200,
          ok: true,
          async json() {
            return body;
          },
        };
      throw new Error(`unexpected fetch ${url}`);
    },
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
    fetchImpl: async () => ({
      status: 200,
      ok: true,
      async json() {
        return body;
      },
    }),
  });
  assert.equal(breached, false);
});

/** Fetch double: a non-empty queue that merged 10 minutes ago, with these merge_group runs. */
function queueWithRuns(runs) {
  return async url => {
    const json = body => ({
      status: 200,
      ok: true,
      async json() {
        return body;
      },
    });
    if (String(url).includes('/graphql'))
      return json({
        data: {
          repository: {
            mergeQueue: {
              entries: { totalCount: 6, nodes: [{ enqueuedAt: iso(40) }] },
            },
            pullRequests: { nodes: [{ mergedAt: iso(10) }] },
          },
        },
      });
    if (String(url).includes('/actions/runs?event=merge_group'))
      return json({ workflow_runs: runs });
    throw new Error(`unexpected fetch ${url}`);
  };
}

const run = (
  minutesAgo,
  status = 'in_progress',
  path = '.github/workflows/ci.yml'
) => ({
  status,
  path,
  created_at: iso(minutesAgo),
});

const evaluate = runs =>
  evaluateMergeQueueStallGuard({
    token: 't',
    nowMs: NOW,
    apiUrl: 'https://api.example.com',
    fetchImpl: queueWithRuns(runs),
  });

test('goes red when a merge group runs past 25 minutes, before the stall budget (JOV-17305)', async () => {
  // Dec 22 15:34-16:52: groups ran 28-40 minutes and the 30-minute timeout removed them.
  const { breached, row, groupAge } = await evaluate([
    run(28.5),
    run(26),
    run(14),
    run(3, 'queued'),
  ]);
  assert.equal(row.status === 'stale', false);
  assert.equal(groupAge.slow, true);
  assert.equal(groupAge.reason, 'merge-group-running-28.5m-over-25m');
  assert.equal(breached, true);
});

test('stays green on the slowest healthy merge group seen Dec 18-22 (22.9 min)', async () => {
  const { breached, groupAge } = await evaluate([
    run(22.9),
    run(18.1),
    run(8.2),
  ]);
  assert.equal(groupAge.slow, false);
  assert.equal(breached, false);
});

test('ignores finished runs, other workflows and leftover runs GitHub never closed', async () => {
  const { breached, groupAge } = await evaluate([
    run(40, 'completed'),
    run(45, 'queued', '.github/workflows/fork-pr-gate.yml'),
    run(100000, 'queued'),
    run(5),
  ]);
  assert.equal(groupAge.oldestMinutes, 5);
  assert.equal(breached, false);
});
