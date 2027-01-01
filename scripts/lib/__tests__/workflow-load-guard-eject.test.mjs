import { describe, expect, it, vi } from 'vitest';
import {
  applyMergeGroupFailure,
  isHeldWorkflowFailure,
  PR_SIZE_GUARD_WORKFLOW_ID,
  WORKFLOW_LOAD_STEP,
} from '../../merge-group-failure-hold.mjs';
import { FORBIDDEN_PINNED_JOB_CONTEXTS } from '../merge-queue-guard.mjs';
import { ADVISORY_CHECK_NAMES } from '../pr-check-failures.mjs';

const SHA = 'a'.repeat(40);
const GROUP = 'd'.repeat(40);
const sizeGuardRun = {
  id: 123,
  workflow_id: PR_SIZE_GUARD_WORKFLOW_ID,
  run_attempt: 1,
  event: 'merge_group',
  status: 'completed',
  conclusion: 'failure',
  path: '.github/workflows/pr-size-guard.yml',
  head_branch: `gh-readonly-queue/main/pr-42-${SHA}`,
  head_sha: GROUP,
  created_at: '2026-09-30T10:05:00Z',
  html_url: 'https://github.com/JovieInc/Jovie/actions/runs/123',
  repository: { full_name: 'JovieInc/Jovie' },
  head_repository: { full_name: 'JovieInc/Jovie' },
};
const timeline = [
  { __typename: 'PullRequestCommit', commit: { oid: SHA } },
  { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-09-30T10:00:00Z' },
];

describe('Workflow Load Guard setup must not eject (JOV-18671)', () => {
  it('treats Set up job / empty failedSteps as not a held workflow failure', () => {
    expect(isHeldWorkflowFailure(sizeGuardRun, ['Set up job'])).toBe(false);
    expect(isHeldWorkflowFailure(sizeGuardRun, [])).toBe(false);
    expect(isHeldWorkflowFailure(sizeGuardRun, ['Complete job'])).toBe(false);
    expect(isHeldWorkflowFailure(sizeGuardRun, [WORKFLOW_LOAD_STEP])).toBe(
      true
    );
  });

  it('does not dequeue or write hold for a setup-only PR Size Guard failure', async () => {
    const writeStatus = vi.fn();
    const dequeuePullRequest = vi.fn();
    const disableAutoMerge = vi.fn();
    for (const failedSteps of [[], ['Set up job'], ['Complete job']]) {
      writeStatus.mockClear();
      dequeuePullRequest.mockClear();
      disableAutoMerge.mockClear();
      const result = await applyMergeGroupFailure(
        {
          repository: 'JovieInc/Jovie',
          run: sizeGuardRun,
          timeline,
          failedSteps,
          statuses: [],
        },
        {
          writeStatus,
          readPullRequest: vi.fn(async () => ({
            id: 'PR_42',
            state: 'OPEN',
            headRefOid: SHA,
            isInMergeQueue: true,
            mergeQueueEntry: { id: 'MQE_42', headCommit: { oid: GROUP } },
            autoMergeRequest: { enabledAt: '2026-09-30T10:00:00Z' },
          })),
          dequeuePullRequest,
          disableAutoMerge,
        }
      );
      expect(result).toMatchObject({
        skipped: true,
        reason: 'not-a-held-workflow-failure',
        statusWritten: false,
        dequeued: false,
        autoMergeDisabled: false,
      });
      expect(writeStatus).not.toHaveBeenCalled();
      expect(dequeuePullRequest).not.toHaveBeenCalled();
      expect(disableAutoMerge).not.toHaveBeenCalled();
    }
  });

  it('keeps Workflow Load Guard names advisory and unpinnable', () => {
    for (const name of [
      'Workflow Load Guard',
      'Workflow Load Guard (advisory)',
      'Workflow Load Guard (merge-group inactive)',
      'Workflow Load Guard (advisory inactive)',
    ]) {
      expect(ADVISORY_CHECK_NAMES).toContain(name);
      expect(FORBIDDEN_PINNED_JOB_CONTEXTS).toContain(name);
    }
  });
});
