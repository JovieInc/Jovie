import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRead, mockComment, mockMove, mockDispatch } = vi.hoisted(() => ({
  mockRead: vi.fn(),
  mockComment: vi.fn(),
  mockMove: vi.fn(),
  mockDispatch: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('workflow', () => ({
  createHook: vi.fn(),
  getStepMetadata: () => ({ stepId: 'step_1' }),
  getWorkflowMetadata: () => ({ workflowRunId: 'wrun_1' }),
  sleep: vi.fn(),
}));
vi.mock('@/lib/reasoning-jobs/linear.server', () => ({
  readReasoningIssue: mockRead,
  commentOnce: mockComment,
  moveIssueToState: mockMove,
}));
vi.mock('@/lib/reasoning-jobs/host-activity.server', () => ({
  dispatchHostActivity: mockDispatch,
}));

import {
  claimReasoningJob,
  isGather,
  isProposal,
  loadReasoningJob,
  publishReasoningResult,
  requestHostActivity,
  toModelOutcome,
} from '@/workflows/reasoning-job';

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';
const DESCRIPTION =
  '```json\n{"schema":"summer.reasoning-job/v1","question":"Rank"}\n```';

function issue(overrides: Record<string, unknown> = {}) {
  return {
    id: ISSUE_ID,
    identifier: 'JOV-900',
    title: 'Rank',
    description: DESCRIPTION,
    stateType: 'unstarted',
    teamId: 'team_1',
    labels: ['reasoning-job'],
    ...overrides,
  };
}

describe('reasoning job workflow steps', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads only labeled, open jobs that carry a job block', async () => {
    mockRead.mockResolvedValueOnce(null);
    expect(await loadReasoningJob(ISSUE_ID)).toEqual({
      kind: 'skip',
      reason: 'issue not found',
    });
    mockRead.mockResolvedValueOnce(issue({ labels: [] }));
    expect((await loadReasoningJob(ISSUE_ID)).kind).toBe('skip');
    mockRead.mockResolvedValueOnce(issue({ stateType: 'completed' }));
    expect(await loadReasoningJob(ISSUE_ID)).toEqual({
      kind: 'skip',
      reason: 'issue is completed',
    });
    mockRead.mockResolvedValueOnce(issue({ description: 'plain' }));
    expect((await loadReasoningJob(ISSUE_ID)).kind).toBe('skip');
    mockRead.mockResolvedValueOnce(issue());
    expect(await loadReasoningJob(ISSUE_ID)).toMatchObject({
      kind: 'job',
      teamId: 'team_1',
      expired: false,
      job: { identifier: 'JOV-900', question: 'Rank' },
    });
  });

  it('claims by moving the issue to In Progress and commenting under a step-scoped key', async () => {
    mockRead.mockResolvedValueOnce(issue());
    const loaded = await loadReasoningJob(ISSUE_ID);
    if (loaded.kind !== 'job') throw new Error('job expected');
    await claimReasoningJob(loaded.job, 'team_1', 'wrun_1');
    expect(mockMove).toHaveBeenCalledWith(ISSUE_ID, 'team_1', 'In Progress');
    expect(mockComment).toHaveBeenCalledWith(
      ISSUE_ID,
      expect.stringContaining('wrun_1'),
      'step_1:claim'
    );

    await requestHostActivity('wrun_1', loaded.job, 'gather', 'tok');
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'gather',
        token: 'tok',
        idempotencyKey: 'step_1:dispatch',
      })
    );

    await publishReasoningResult(
      loaded.job,
      'wrun_1',
      {
        confidence: 'low',
        agreement: 0,
        reasons: ['adversarial review unavailable'],
      },
      {
        proposal: null,
        review: null,
        research: null,
        priorArt: null,
        gbrainSlug: null,
      }
    );
    expect(mockComment).toHaveBeenLastCalledWith(
      ISSUE_ID,
      expect.stringContaining('summer-reasoning-result:v1'),
      'step_1:result'
    );
  });

  it('turns host results into model outcomes', () => {
    expect(toModelOutcome(null, isProposal)).toEqual({
      model: null,
      output: null,
      error: 'host activity timed out',
    });
    expect(
      toModelOutcome({ ok: true, model: 'm', output: { nope: 1 } }, isProposal)
        .output
    ).toBeNull();
    expect(
      toModelOutcome({ ok: false, model: 'm', error: 'quota' }, isProposal)
        .error
    ).toBe('quota');
    expect(
      toModelOutcome(
        { ok: true, model: 'm', output: { ranking: [] } },
        isProposal
      )
    ).toEqual({ model: 'm', output: { ranking: [] } });
    expect(isGather({ context: 'c', priorArt: { status: 'ok' } })).toBe(true);
    expect(isGather({ context: 'c' })).toBe(false);
  });
});
