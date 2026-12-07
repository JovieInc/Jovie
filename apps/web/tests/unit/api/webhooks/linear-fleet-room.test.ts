import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSchedule = vi.hoisted(() => vi.fn());
const mockSnapshotRefresh = vi.hoisted(() => vi.fn());
const mockAcquireRecentDispatch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/env-server', () => ({
  env: { LINEAR_WEBHOOK_SECRET: 'linear-secret', GH_DISPATCH_TOKEN: 'gh' },
}));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/webhooks/recent-dispatch', () => ({
  acquireRecentDispatch: mockAcquireRecentDispatch,
  clearRecentDispatch: vi.fn(),
}));
vi.mock('@/lib/ovie/fleet-room.server', () => ({
  isFleetRoomWebhookCandidate: (payload: {
    type?: string;
    action?: string;
    data?: { body?: string };
  }) =>
    payload.type === 'Comment' &&
    ['create', 'update'].includes(payload.action ?? '') &&
    payload.data?.body?.startsWith('[') === true,
  scheduleFleetRoomWebhook: mockSchedule,
}));

vi.mock('@/lib/ovie/linear-issue-snapshot.server', () => ({
  isLinearIssueSnapshotRefreshCandidate: (payload: {
    type?: string;
    data?: { team?: { key?: string } };
  }) =>
    payload.type === 'Issue' &&
    (!payload.data?.team?.key || payload.data.team.key === 'JOV'),
  scheduleLinearIssueSnapshotRefresh: mockSnapshotRefresh,
}));

describe('Linear webhook to Ovie fleet room', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockAcquireRecentDispatch.mockResolvedValue({
      acquired: true,
      reason: 'acquired',
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-11T21:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('hands each verified payload to the fleet room and keeps its own outcome', async () => {
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const payload = {
      type: 'Comment',
      action: 'create',
      createdAt: '2026-11-11T20:59:00.000Z',
      data: { id: 'c1', body: '[Lola → Elsa] hi', createdAt: '2026-11-11' },
    };
    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', 'linear-secret')
      .update(body)
      .digest('hex');
    const response = await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': signature },
        body,
      }) as never
    );
    expect(mockSchedule).toHaveBeenCalledWith(payload);
    expect(response.status).toBe(200);
  });

  it('never reaches the fleet room with an unsigned body', async () => {
    mockSchedule.mockClear();
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const response = await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': 'bad' },
        body: '{}',
      }) as never
    );
    expect(response.status).toBe(401);
    expect(mockSchedule).not.toHaveBeenCalled();
  });

  it('schedules a Linear issue snapshot refresh for a verified Issue event only', async () => {
    mockSnapshotRefresh.mockClear();
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const payload = {
      type: 'Issue',
      action: 'update',
      createdAt: '2026-11-11T20:59:00.000Z',
      data: { id: 'i1', identifier: 'JOV-1', team: { key: 'JOV' } },
    };
    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', 'linear-secret')
      .update(body)
      .digest('hex');
    await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': signature },
        body,
      }) as never
    );
    expect(mockSnapshotRefresh).toHaveBeenCalledWith(payload);

    mockSnapshotRefresh.mockClear();
    await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': 'bad' },
        body,
      }) as never
    );
    expect(mockSnapshotRefresh).not.toHaveBeenCalled();
  });

  it('rejects stale task candidates before durable claim or scheduling', async () => {
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const payload = {
      type: 'Issue',
      action: 'update',
      webhookTimestamp: Date.now() - 6 * 60 * 60 * 1000 - 1,
      data: { id: 'i1', identifier: 'JOV-1', team: { key: 'JOV' } },
    };
    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', 'linear-secret')
      .update(body)
      .digest('hex');
    const response = await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': signature },
        body,
      }) as never
    );

    expect(await response.json()).toMatchObject({
      ignored: true,
      reason: 'stale-provider-event',
    });
    expect(mockAcquireRecentDispatch).not.toHaveBeenCalled();
    expect(mockSchedule).not.toHaveBeenCalled();
    expect(mockSnapshotRefresh).not.toHaveBeenCalled();
  });

  it('does not schedule duplicate task candidates', async () => {
    mockAcquireRecentDispatch.mockResolvedValue({
      acquired: false,
      reason: 'duplicate',
    });
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const payload = {
      type: 'Issue',
      action: 'update',
      webhookTimestamp: Date.now(),
      data: { id: 'i1', identifier: 'JOV-1', team: { key: 'JOV' } },
    };
    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', 'linear-secret')
      .update(body)
      .digest('hex');
    const response = await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': signature },
        body,
      }) as never
    );

    expect(await response.json()).toMatchObject({ deduplicated: true });
    expect(mockSchedule).not.toHaveBeenCalled();
    expect(mockSnapshotRefresh).not.toHaveBeenCalled();
  });

  it('ignores irrelevant events without claiming or scheduling work', async () => {
    const { POST } = await import('@/app/api/webhooks/linear/route');
    const payload = {
      type: 'Comment',
      action: 'create',
      webhookTimestamp: 'not-a-date',
      data: {
        id: 'c1',
        body: 'Ordinary discussion',
        createdAt: '2026-11-11T20:59:00.000Z',
      },
    };
    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', 'linear-secret')
      .update(body)
      .digest('hex');
    const response = await POST(
      new Request('https://example.com/api/webhooks/linear', {
        method: 'POST',
        headers: { 'linear-signature': signature },
        body,
      }) as never
    );

    expect(await response.json()).toEqual({ received: true, ignored: true });
    expect(mockAcquireRecentDispatch).not.toHaveBeenCalled();
    expect(mockSchedule).not.toHaveBeenCalled();
    expect(mockSnapshotRefresh).not.toHaveBeenCalled();
  });
});
