import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGraphql, mockRest, mockEnv } = vi.hoisted(() => ({
  mockGraphql: vi.fn(),
  mockRest: vi.fn(),
  mockEnv: {
    LINEAR_API_KEY: 'lin_key' as string | undefined,
    GH_DISPATCH_TOKEN: 'gh_token' as string | undefined,
    VERCEL_GIT_REPO_OWNER: undefined as string | undefined,
    VERCEL_GIT_REPO_SLUG: undefined as string | undefined,
  },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env-server', () => ({ env: mockEnv }));
vi.mock('@/lib/api-client/server', () => ({
  createWebLinearClient: () => ({ graphql: mockGraphql }),
  createWebGitHubClient: () => ({ rest: mockRest }),
}));

import {
  dispatchHostActivity,
  signHostActivity,
  verifyHostActivitySignature,
} from '@/lib/reasoning-jobs/host-activity.server';
import {
  commentOnce,
  deterministicCommentId,
  moveIssueToState,
  readReasoningIssue,
} from '@/lib/reasoning-jobs/linear.server';

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';

describe('reasoning-job Linear projection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.LINEAR_API_KEY = 'lin_key';
  });

  it('derives a stable UUID-shaped comment id per idempotency key', () => {
    const id = deterministicCommentId('step_1:result');
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(deterministicCommentId('step_1:result')).toBe(id);
    expect(deterministicCommentId('step_2:result')).not.toBe(id);
  });

  it('reads the issue fields the workflow needs', async () => {
    mockGraphql.mockResolvedValueOnce({
      issue: {
        id: ISSUE_ID,
        identifier: 'JOV-900',
        title: 'Rank',
        description: 'd',
        state: { type: 'unstarted' },
        team: { id: 'team_1' },
        labels: { nodes: [{ name: 'reasoning-job' }] },
      },
    });
    expect(await readReasoningIssue(ISSUE_ID)).toEqual({
      id: ISSUE_ID,
      identifier: 'JOV-900',
      title: 'Rank',
      description: 'd',
      stateType: 'unstarted',
      teamId: 'team_1',
      labels: ['reasoning-job'],
    });
    mockGraphql.mockResolvedValueOnce({ issue: null });
    expect(await readReasoningIssue(ISSUE_ID)).toBeNull();
  });

  it('creates a comment once and skips it when a retry finds it', async () => {
    mockGraphql
      .mockResolvedValueOnce({ comment: null })
      .mockResolvedValueOnce({ commentCreate: { success: true } });
    const id = await commentOnce(ISSUE_ID, 'body', 'step_1:claim');
    expect(mockGraphql).toHaveBeenLastCalledWith(
      expect.stringContaining('commentCreate'),
      { input: { id, issueId: ISSUE_ID, body: 'body' } },
      { priority: 'default' }
    );

    mockGraphql.mockReset().mockResolvedValueOnce({ comment: { id } });
    expect(await commentOnce(ISSUE_ID, 'body', 'step_1:claim')).toBe(id);
    expect(mockGraphql).toHaveBeenCalledTimes(1);
  });

  it('moves an issue by state name within its team', async () => {
    mockGraphql
      .mockResolvedValueOnce({ workflowStates: { nodes: [{ id: 'state_1' }] } })
      .mockResolvedValueOnce({ issueUpdate: { success: true } });
    await moveIssueToState(ISSUE_ID, 'team_1', 'Done');
    expect(mockGraphql).toHaveBeenLastCalledWith(
      expect.stringContaining('issueUpdate'),
      { id: ISSUE_ID, stateId: 'state_1' },
      { priority: 'default' }
    );
    mockGraphql.mockResolvedValueOnce({ workflowStates: { nodes: [] } });
    await expect(moveIssueToState(ISSUE_ID, 'team_1', 'Nope')).rejects.toThrow(
      'Linear state Nope not found'
    );
  });

  it('fails closed without a Linear key', async () => {
    mockEnv.LINEAR_API_KEY = undefined;
    await expect(readReasoningIssue(ISSUE_ID)).rejects.toThrow(
      'LINEAR_API_KEY'
    );
  });
});

describe('reasoning host activity transport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.GH_DISPATCH_TOKEN = 'gh_token';
  });

  const request = {
    runId: 'wrun_1',
    issueId: ISSUE_ID,
    identifier: 'JOV-900',
    kind: 'gather' as const,
    token: 'tok',
    idempotencyKey: 'step_1:dispatch',
  };

  it('sends one repository_dispatch per activity', async () => {
    mockRest.mockResolvedValueOnce({ status: 204 });
    await dispatchHostActivity(request);
    expect(mockRest).toHaveBeenCalledWith(
      'POST',
      'repos/JovieInc/Jovie/dispatches',
      {
        event_type: 'reasoning_host_activity',
        client_payload: {
          run_id: 'wrun_1',
          issue_id: ISSUE_ID,
          issue_identifier: 'JOV-900',
          kind: 'gather',
          token: 'tok',
          idempotency_key: 'step_1:dispatch',
        },
      },
      { priority: 'default' }
    );
  });

  it('throws on a rejected dispatch or a missing token so the step retries', async () => {
    mockRest.mockResolvedValueOnce({ status: 422 });
    await expect(dispatchHostActivity(request)).rejects.toThrow('HTTP 422');
    mockEnv.GH_DISPATCH_TOKEN = undefined;
    await expect(dispatchHostActivity(request)).rejects.toThrow(
      'GH_DISPATCH_TOKEN'
    );
  });

  it('verifies signatures inside the skew window only', () => {
    const secret = 's'.repeat(40);
    const now = Date.parse('2026-12-18T12:00:00Z');
    const timestamp = String(now);
    const signature = signHostActivity(timestamp, 'payload', secret);
    const base = {
      payload: 'payload',
      signature,
      timestamp,
      secret,
      nowMs: now,
    };
    expect(verifyHostActivitySignature(base)).toBe(true);
    expect(
      verifyHostActivitySignature({ ...base, timestamp: String(now / 1000) })
    ).toBe(false);
    expect(
      verifyHostActivitySignature({
        ...base,
        timestamp: String(now / 1000),
        signature: signHostActivity(String(now / 1000), 'payload', secret),
      })
    ).toBe(true);
    expect(verifyHostActivitySignature({ ...base, payload: 'other' })).toBe(
      false
    );
    expect(
      verifyHostActivitySignature({ ...base, nowMs: now + 6 * 60_000 })
    ).toBe(false);
    expect(verifyHostActivitySignature({ ...base, signature: 'nope' })).toBe(
      false
    );
    expect(verifyHostActivitySignature({ ...base, timestamp: null })).toBe(
      false
    );
  });
});
