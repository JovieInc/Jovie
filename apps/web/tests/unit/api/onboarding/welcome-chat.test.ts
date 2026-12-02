import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  transaction: vi.fn(),
  handoff: vi.fn(),
  work: vi.fn(),
  sessionId: vi.fn(),
  sessionError: vi.fn(),
  capture: vi.fn(),
  seed: vi.fn(),
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mocks.session,
  withDbSessionTx: mocks.transaction,
}));
vi.mock('@/lib/db/onboarding-first-action', () => ({
  ensureOnboardingFirstAction: mocks.handoff,
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: mocks.sessionId,
}));
vi.mock('@/lib/tasks/chat-work-record', () => ({
  ensureChatWorkRecord: mocks.work,
}));
vi.mock('@/app/api/chat/session-error-response', () => ({
  getSessionErrorResponse: mocks.sessionError,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('@/lib/onboarding/presence-build', () => ({
  seedOnboardingPresenceBuild: mocks.seed,
}));

import { POST } from '@/app/api/onboarding/welcome-chat/route';

const tx = {};
const post = (body: unknown = {}) =>
  POST(
    new Request('https://jov.ie/api/onboarding/welcome-chat', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );

describe('POST /api/onboarding/welcome-chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session.mockResolvedValue({
      user: { id: 'user_123', clerkId: 'ba:better-auth-user' },
      profile: { id: 'profile_123', displayName: 'My artist' },
    });
    mocks.transaction.mockImplementation(callback => callback(tx));
    mocks.handoff.mockResolvedValue({
      conversationId: 'saved_chat',
      reused: true,
    });
    mocks.sessionId.mockResolvedValue('signed_onboarding_session');
    mocks.sessionError.mockReturnValue(null);
    mocks.work.mockResolvedValue(undefined);
  });

  it('continues the saved chat with the trusted actor and signed onboarding session', async () => {
    const response = await post({
      initialReply: '  My launch goal  ',
      profileId: 'foreign',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: true,
      conversationId: 'saved_chat',
      route: '/app/chat/saved_chat?panel=profile&from=onboarding',
      reused: true,
      presenceBuildRunId: null,
    });
    expect(mocks.handoff).toHaveBeenCalledWith(tx, {
      userId: 'user_123',
      profileId: 'profile_123',
      displayName: 'My artist',
      onboardingSessionId: 'signed_onboarding_session',
      initialReply: 'My launch goal',
    });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      clerkUserId: 'user_123',
    });
    expect(mocks.work).toHaveBeenCalledWith({
      conversationId: 'saved_chat',
      creatorProfileId: 'profile_123',
    });
    expect(mocks.seed).not.toHaveBeenCalled();
  });

  it('creates a handoff without automatically launching speculative tasks', async () => {
    mocks.handoff.mockResolvedValueOnce({
      conversationId: 'new_chat',
      reused: false,
    });
    const response = await post();
    expect(response.status).toBe(201);
    expect((await response.json()).presenceBuildRunId).toBeNull();
    expect(mocks.seed).not.toHaveBeenCalled();
  });

  it('returns 404 when there is no active profile', async () => {
    mocks.session.mockResolvedValueOnce({
      user: { id: 'user_123' },
      profile: null,
    });
    expect((await post()).status).toBe(404);
    expect(mocks.handoff).not.toHaveBeenCalled();
  });

  it('rejects oversized initial replies before changing a conversation', async () => {
    expect((await post({ initialReply: 'x'.repeat(2001) })).status).toBe(400);
    expect(mocks.handoff).not.toHaveBeenCalled();
  });

  it('preserves the handoff if the Work index is temporarily unavailable', async () => {
    mocks.work.mockRejectedValueOnce(new Error('index unavailable'));
    expect((await post()).status).toBe(200);
    expect(mocks.capture).toHaveBeenCalledWith(
      'Failed to create chat work record',
      expect.any(Error),
      expect.any(Object)
    );
  });

  it('maps session errors and fails closed on bootstrap errors', async () => {
    mocks.transaction.mockRejectedValueOnce(new Error('Unauthorized'));
    mocks.sessionError.mockReturnValueOnce(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    );
    expect((await post()).status).toBe(401);
    mocks.transaction.mockRejectedValueOnce(new Error('db unavailable'));
    expect((await post()).status).toBe(500);
  });
});
