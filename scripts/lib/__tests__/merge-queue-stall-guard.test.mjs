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

/** Fetch double: a non-empty queue that merged 10 minutes ago, one active merge_group run. */
function queueWithJobs(jobs) {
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
              entries: { totalCount: 6, nodes: [{ enqueuedAt: iso(20) }] },
            },
            pullRequests: { nodes: [{ mergedAt: iso(10) }] },
          },
        },
      });
    if (String(url).includes('/actions/runs?event=merge_group'))
      return json({
        workflow_runs: [
          { id: 7, status: 'in_progress' },
          { id: 8, status: 'completed' },
        ],
      });
    if (String(url).includes('/actions/runs/7/jobs')) return json({ jobs });
    throw new Error(`unexpected fetch ${url}`);
  };
}

const job = (createdAgo, startedAgo) => ({
  status: startedAgo === null ? 'queued' : 'in_progress',
  created_at: iso(createdAgo),
  started_at: startedAgo === null ? null : iso(startedAgo),
});

test('evaluateMergeQueueStallGuard goes red on runner starvation before the stall budget (JOV-17305)', async () => {
  // Dec 22 shape: jobs wait 3-5 minutes for a runner while main merged 10 minutes ago.
  const jobs = [
    job(9, 5),
    job(8, 4),
    job(7, 3),
    job(6, 2),
    job(6, null),
    job(5, null),
  ];
  const { breached, row, runnerWait } = await evaluateMergeQueueStallGuard({
    token: 't',
    nowMs: NOW,
    apiUrl: 'https://api.example.com',
    fetchImpl: queueWithJobs(jobs),
  });
  assert.equal(row.status === 'stale', false);
  assert.equal(runnerWait.starved, true);
  assert.match(runnerWait.reason, /^runner-starved-p90-/);
  assert.equal(breached, true);
});

test('evaluateMergeQueueStallGuard stays green when runners pick jobs up promptly', async () => {
  const jobs = [
    job(9, 8.9),
    job(8, 7.95),
    job(7, 6.9),
    job(6, 5.9),
    job(1, null),
  ];
  const { breached, runnerWait } = await evaluateMergeQueueStallGuard({
    token: 't',
    nowMs: NOW,
    apiUrl: 'https://api.example.com',
    fetchImpl: queueWithJobs(jobs),
  });
  assert.equal(runnerWait.starved, false);
  assert.equal(breached, false);
});
