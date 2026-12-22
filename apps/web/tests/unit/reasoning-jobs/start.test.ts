import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockStart, mockEnv } = vi.hoisted(() => ({
  mockStart: vi.fn(),
  mockEnv: { REASONING_JOB_WORKFLOW_ENABLED: 'true' as string | undefined },
}));

const { FakeHookConflictError } = vi.hoisted(() => {
  class FakeHookConflictError extends Error {
    constructor(readonly conflictingRunId: string) {
      super('conflict');
    }
    static is(error: unknown): error is FakeHookConflictError {
      return error instanceof FakeHookConflictError;
    }
  }
  return { FakeHookConflictError };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: mockEnv }));
vi.mock('workflow/api', () => ({ start: mockStart }));
vi.mock('workflow/errors', () => ({
  HookConflictError: FakeHookConflictError,
}));
vi.mock('@/workflows/reasoning-job', () => ({
  reasoningJobWorkflow: 'reasoningJobWorkflow',
}));

import {
  isReasoningJobWorkflowEnabled,
  startReasoningJobFromWebhook,
  startReasoningJobRun,
} from '@/lib/reasoning-jobs/start.server';

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';

describe('startReasoningJobRun', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts one run keyed by the issue hook token', async () => {
    mockStart.mockResolvedValueOnce({ runId: 'wrun_1' });
    expect(await startReasoningJobRun(ISSUE_ID)).toEqual({
      started: true,
      runId: 'wrun_1',
    });
    expect(mockStart).toHaveBeenCalledWith(
      'reasoningJobWorkflow',
      [{ issueId: ISSUE_ID }],
      {
        hook: {
          token: `reasoning:${ISSUE_ID}`,
          metadata: { issueId: ISSUE_ID },
        },
      }
    );
  });

  it('routes a duplicate delivery to the run that owns the token', async () => {
    mockStart.mockResolvedValueOnce({ runId: 'wrun_1' });
    mockStart.mockRejectedValueOnce(new FakeHookConflictError('wrun_1'));
    await startReasoningJobRun(ISSUE_ID);
    expect(await startReasoningJobRun(ISSUE_ID)).toEqual({
      started: false,
      duplicate: true,
      runId: 'wrun_1',
    });
  });

  it('rethrows other start failures and refuses malformed ids', async () => {
    mockStart.mockRejectedValueOnce(new Error('world down'));
    await expect(startReasoningJobRun(ISSUE_ID)).rejects.toThrow('world down');
    expect(await startReasoningJobRun('JOV-1')).toEqual({
      started: false,
      duplicate: false,
      reason: 'invalid issue id',
    });
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('starts from a queued reasoning-job Issue event only while enabled', async () => {
    const payload = {
      type: 'Issue',
      action: 'update',
      data: {
        id: ISSUE_ID,
        identifier: 'JOV-900',
        team: { key: 'JOV' },
        state: { type: 'unstarted' },
        labels: [{ name: 'reasoning-job' }],
      },
    };
    mockStart.mockResolvedValueOnce({ runId: 'wrun_2' });
    expect(await startReasoningJobFromWebhook(payload)).toEqual({
      started: true,
      runId: 'wrun_2',
    });
    expect(
      await startReasoningJobFromWebhook({
        ...payload,
        data: { ...payload.data, state: { type: 'started' } },
      })
    ).toBeUndefined();
    expect(
      await startReasoningJobFromWebhook({ ...payload, type: 'Comment' })
    ).toBeUndefined();
    mockEnv.REASONING_JOB_WORKFLOW_ENABLED = undefined;
    expect(isReasoningJobWorkflowEnabled()).toBe(false);
    expect(await startReasoningJobFromWebhook(payload)).toBeUndefined();
    expect(mockStart).toHaveBeenCalledTimes(1);
  });
});
