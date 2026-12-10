import { expect, it, vi } from 'vitest';
import {
  applyMergeGroupFailure,
  FAILURE_HOLD_CONTEXT,
} from '../../merge-group-failure-hold.mjs';

const SOURCE = '1f0b2f3c3926c505b4a352cd27f4ace15e31e639';
const GROUP = '8269311b68937709d44dd727cbd24aa3c8d6470d';
const BASE = '99174d945e6396472257ef74ee0a33849f424649';
const repository = 'JovieInc/Jovie';
const failureInput = {
  repository,
  run: {
    id: 47170353521,
    workflow_id: 178737329,
    run_attempt: 1,
    event: 'merge_group',
    status: 'completed',
    conclusion: 'failure',
    path: '.github/workflows/ci.yml',
    head_branch: `gh-readonly-queue/main/pr-27553-${BASE}`,
    head_sha: GROUP,
    created_at: '2026-12-03T18:07:20Z',
    html_url: `https://github.com/${repository}/actions/runs/47170353521`,
    repository: { full_name: repository },
    head_repository: { full_name: repository },
  },
  timeline: [
    { __typename: 'PullRequestCommit', commit: { oid: SOURCE } },
    { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-12-03T18:07:15Z' },
  ],
  failedSteps: ['Run structural ci-fast lane'],
  structuralSource: { path: 'scripts/hooks/pre-push-gate.test.mjs', line: 57 },
  aheadGroup: { baseOnMain: true },
  statuses: [],
};

it.each([
  { label: 'merged', after: { state: 'MERGED' }, terminal: true },
  { label: 'closed', after: { state: 'CLOSED' }, terminal: true },
  { label: 'open', after: { state: 'OPEN' } },
  { label: 'a different head', after: { headRefOid: GROUP } },
  { label: 'a different PR', after: { id: 'another' } },
  { label: 'an unverified queue', after: { isInMergeQueue: undefined } },
  {
    label: 'a retained queue entry',
    after: { mergeQueueEntry: { id: 'MQE_42' } },
  },
  { label: 'a retained auto-merge request', after: { autoMergeRequest: {} } },
  { label: 'a failed reread', after: null },
  { label: 'another PR in the error', after: {}, errorPr: 99 },
])(
  'checks the exact terminal PR after ambiguous dequeue ($label)',
  async ({ after, terminal, errorPr = 27553 }) => {
    const queued = {
      id: 'PR_kwDOPXNGM88AAAABT7CSGw',
      state: 'OPEN',
      headRefOid: SOURCE,
      isInMergeQueue: true,
      mergeQueueEntry: { id: 'MQE_42', headCommit: { oid: GROUP } },
      autoMergeRequest: null,
    };
    let attempted = false;
    let readsAfterDequeue = 0;
    const error = Object.assign(new Error('Queue dequeue request failed'), {
      stderr: Buffer.from(`gh: Failed to remove PR #${errorPr} "Queue test"\n`),
    });
    const io = {
      writeStatus: vi.fn(),
      readPullRequest: vi.fn(async () => {
        if (!attempted) return queued;
        readsAfterDequeue += 1;
        if (!after) throw new Error('GitHub read unavailable');
        return {
          ...queued,
          state: 'MERGED',
          isInMergeQueue: false,
          mergeQueueEntry: null,
          ...after,
        };
      }),
      dequeuePullRequest: vi.fn(async () => {
        attempted = true;
        throw error;
      }),
      disableAutoMerge: vi.fn(),
    };
    const result = applyMergeGroupFailure(failureInput, io);
    if (terminal)
      await expect(result).resolves.toMatchObject({
        statusWritten: true,
        dequeued: false,
        dequeueOutcome: 'already-terminal',
        exactHeadStillCurrent: false,
      });
    else await expect(result).rejects.toBe(error);
    expect(io.writeStatus).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ context: FAILURE_HOLD_CONTEXT, sha: SOURCE })
    );
    expect(readsAfterDequeue).toBe(errorPr === 27553 ? 1 : 0);
    expect(io.dequeuePullRequest).toHaveBeenCalledOnce();
    expect(io.disableAutoMerge).not.toHaveBeenCalled();
  }
);
