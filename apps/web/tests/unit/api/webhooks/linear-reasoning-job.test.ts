import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mockAcquireRecentDispatch,
  mockEnv,
  mockServerFetch,
  sign,
} from './linear-fixtures';

const { mockStartReasoningJobRun, mockEnabled } = vi.hoisted(() => ({
  mockStartReasoningJobRun: vi.fn(),
  mockEnabled: vi.fn(),
}));

vi.mock('@/lib/reasoning-jobs/start.server', async () => {
  const { isReasoningJobWebhook } = await import(
    '@jovie/agent-transport-contracts/reasoning-job'
  );
  return {
    startReasoningJobFromWebhook: async (payload: unknown) => {
      if (!mockEnabled()) return undefined;
      const issueId = isReasoningJobWebhook(payload);
      return issueId ? mockStartReasoningJobRun(issueId) : undefined;
    },
  };
});

const ISSUE_ID = '4f0c6c1e-9b0a-4d8e-a1a1-1b2c3d4e5f60';

function reasoningPayload(overrides: Record<string, unknown> = {}) {
  return {
    type: 'Issue',
    action: 'create',
    createdAt: '2026-12-18T12:00:00.000Z',
    data: {
      id: ISSUE_ID,
      identifier: 'JOV-900',
      title: 'Rank the bets',
      teamId: 'bdc09edc-f91c-4a06-b308-74b4fcf093f8',
      team: { key: 'JOV' },
      state: { name: 'Queued', type: 'unstarted' },
      labels: [{ id: 'l1', name: 'reasoning-job' }],
      ...overrides,
    },
  };
}

async function deliver(payload: unknown) {
  const { POST } = await import('@/app/api/webhooks/linear/route');
  const body = JSON.stringify(payload);
  return POST(
    new Request('https://example.com/api/webhooks/linear', {
      method: 'POST',
      headers: { 'linear-signature': sign(body) },
      body,
    }) as never
  );
}

describe('Linear reasoning-job webhook', () => {
  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-18T12:00:05Z'),
    });
    vi.clearAllMocks();
    vi.resetModules();
    mockEnabled.mockReturnValue(true);
    mockAcquireRecentDispatch.mockResolvedValue({
      acquired: true,
      reason: 'acquired',
    });
    expect(mockEnv.LINEAR_WEBHOOK_SECRET).toBe('linear-secret');
  });

  it('starts the reasoning workflow for a labeled, queued JOV issue', async () => {
    mockStartReasoningJobRun.mockResolvedValueOnce({
      started: true,
      runId: 'wrun_1',
    });
    const response = await deliver(reasoningPayload());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      reasoningJob: { started: true, runId: 'wrun_1' },
    });
    expect(mockStartReasoningJobRun).toHaveBeenCalledWith(ISSUE_ID);
    expect(mockServerFetch).not.toHaveBeenCalled();
  });

  it('reports a duplicate delivery as routed to the owning run', async () => {
    mockStartReasoningJobRun.mockResolvedValueOnce({
      started: false,
      duplicate: true,
      runId: 'wrun_1',
    });
    const response = await deliver(reasoningPayload());
    expect((await response.json()).reasoningJob).toEqual({
      started: false,
      duplicate: true,
      runId: 'wrun_1',
    });
  });

  it('does nothing while the flag is off or the issue is not a queued reasoning job', async () => {
    mockEnabled.mockReturnValue(false);
    await deliver(reasoningPayload());
    mockEnabled.mockReturnValue(true);
    await deliver(
      reasoningPayload({ state: { name: 'Backlog', type: 'backlog' } })
    );
    await deliver(reasoningPayload({ labels: [{ id: 'l2', name: 'bug' }] }));
    await deliver(
      reasoningPayload({
        team: { key: 'LYB' },
        teamId: 'other',
        identifier: 'LYB-1',
      })
    );
    expect(mockStartReasoningJobRun).not.toHaveBeenCalled();
  });

  it('returns 500 so Linear retries when the start fails', async () => {
    mockStartReasoningJobRun.mockRejectedValueOnce(new Error('world down'));
    const response = await deliver(reasoningPayload());
    expect(response.status).toBe(500);
  });
});
