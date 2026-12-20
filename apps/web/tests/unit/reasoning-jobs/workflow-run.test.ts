import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockRead,
  mockComment,
  mockMove,
  mockDispatch,
  hostResults,
  mockSleep,
} = vi.hoisted(() => ({
  mockRead: vi.fn(),
  mockComment: vi.fn(),
  mockMove: vi.fn(),
  mockDispatch: vi.fn(),
  hostResults: new Map<string, unknown>(),
  mockSleep: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('workflow', () => ({
  createHook: ({ token }: { token: string }) => {
    const kind = token.split(':')[3] ?? '';
    const pending = hostResults.has(kind)
      ? Promise.resolve(hostResults.get(kind))
      : new Promise(() => {});
    return {
      token,
      getConflict: async () => null,
      dispose: () => {},
      then: (
        resolve: (value: unknown) => unknown,
        reject: (reason: unknown) => unknown
      ) => pending.then(resolve, reject),
    };
  },
  getStepMetadata: () => ({ stepId: 'step_1' }),
  getWorkflowMetadata: () => ({ workflowRunId: 'wrun_1' }),
  sleep: mockSleep,
}));
vi.mock('@/lib/reasoning-jobs/linear.server', () => ({
  readReasoningIssue: mockRead,
  commentOnce: mockComment,
  moveIssueToState: mockMove,
}));
vi.mock('@/lib/reasoning-jobs/host-activity.server', () => ({
  dispatchHostActivity: mockDispatch,
}));

import { reasoningJobWorkflow } from '@/workflows/reasoning-job';

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';

function issue(job: Record<string, unknown>) {
  return {
    id: ISSUE_ID,
    identifier: 'JOV-900',
    title: 'Rank',
    description: `\`\`\`json\n${JSON.stringify({ schema: 'summer.reasoning-job/v1', question: 'Rank', ...job })}\n\`\`\``,
    stateType: 'unstarted',
    teamId: 'team_1',
    labels: ['reasoning-job'],
  };
}

const proposal = {
  summary: 'Do JOV-1',
  confidence: 0.9,
  ranking: [{ id: 'JOV-1' }, { id: 'JOV-2' }, { id: 'JOV-3' }],
};

function lastResultComment(): Record<string, unknown> {
  const body = String(mockComment.mock.calls.at(-1)?.[1] ?? '');
  const json = body.split('```json\n')[1]?.split('\n```')[0] ?? '{}';
  return JSON.parse(json) as Record<string, unknown>;
}

describe('reasoningJobWorkflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hostResults.clear();
    mockSleep.mockImplementation(() => new Promise(() => {}));
  });

  it('runs gather, propose, review and record, then publishes and moves to Done', async () => {
    mockRead.mockResolvedValue(issue({}));
    hostResults.set('gather', {
      ok: true,
      output: { context: 'ctx', priorArt: { status: 'ok' } },
    });
    hostResults.set('propose', { ok: true, model: 'glm', output: proposal });
    hostResults.set('review', {
      ok: true,
      model: 'grok',
      output: { verdict: 'agree', counterRanking: ['JOV-1', 'JOV-2', 'JOV-9'] },
    });
    hostResults.set('record', {
      ok: true,
      output: { gbrainSlug: 'ops/summer/decisions/x' },
    });

    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toEqual({
      status: 'published',
      identifier: 'JOV-900',
      confidence: 'high',
      state: 'Done',
    });
    expect(mockDispatch.mock.calls.map(call => call[0].kind)).toEqual([
      'gather',
      'propose',
      'review',
      'record',
    ]);
    expect(mockMove.mock.calls.map(call => call[2])).toEqual([
      'In Progress',
      'Done',
    ]);
    expect(lastResultComment()).toMatchObject({
      confidence: 'high',
      proposer: 'glm',
      reviewer: 'grok',
      gbrainSlug: 'ops/summer/decisions/x',
    });
  });

  it('runs research jobs without a proposer or reviewer', async () => {
    mockRead.mockResolvedValue(issue({ decisionType: 'research' }));
    hostResults.set('gather', {
      ok: true,
      output: { context: 'ctx', priorArt: { status: 'ok' } },
    });
    hostResults.set('research', { ok: true, model: 'astra', output: 'memo' });
    hostResults.set('record', { ok: false, error: 'gbrain down' });

    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toMatchObject({
      confidence: 'low',
      state: 'Done',
    });
    expect(mockDispatch.mock.calls.map(call => call[0].kind)).toEqual([
      'gather',
      'research',
      'record',
      'record',
    ]);
    expect(lastResultComment()).toMatchObject({
      gbrainSlug: null,
      proposer: 'astra',
    });
  });

  it('cancels when gather times out after both attempts', async () => {
    mockRead.mockResolvedValue(issue({}));
    mockSleep.mockImplementation(() => Promise.resolve());

    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toMatchObject({
      confidence: 'failed',
      state: 'Canceled',
    });
    expect(mockDispatch).toHaveBeenCalledTimes(2);
    expect(lastResultComment()).toMatchObject({
      reasons: ['context gather failed: host activity timed out'],
    });
  });

  it('cancels an expired job without claiming it and skips non-jobs', async () => {
    mockRead.mockResolvedValueOnce(issue({ deadline: '2000-01-01T00:00:00Z' }));
    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toMatchObject({
      state: 'Canceled',
    });
    expect(mockMove.mock.calls.map(call => call[2])).toEqual(['Canceled']);
    expect(mockDispatch).not.toHaveBeenCalled();

    mockRead.mockResolvedValueOnce(null);
    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toEqual({
      status: 'skipped',
      reason: 'issue not found',
    });
  });

  it('publishes low confidence when the proposer fails', async () => {
    mockRead.mockResolvedValue(issue({}));
    hostResults.set('gather', {
      ok: true,
      output: { context: 'ctx', priorArt: { status: 'ok' } },
    });
    hostResults.set('propose', { ok: false, model: 'glm', error: 'quota' });

    expect(await reasoningJobWorkflow({ issueId: ISSUE_ID })).toMatchObject({
      confidence: 'failed',
      state: 'Canceled',
    });
    expect(mockDispatch.mock.calls.map(call => call[0].kind)).toEqual([
      'gather',
      'propose',
      'propose',
    ]);
  });
});
