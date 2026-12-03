import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  refresh: vi.fn(),
  flag: vi.fn(),
  advance: vi.fn(),
  select: vi.fn(),
  capture: vi.fn(),
}));
vi.mock('@/lib/auth/session', () => ({ getSessionContext: mocks.session }));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/db/refresh-onboarding-first-action', () => ({
  refreshExistingOnboardingFirstAction: mocks.refresh,
}));
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: mocks.flag }));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('@/app/api/chat/session-error-response', () => ({
  getSessionErrorResponse: () => null,
}));
vi.mock('@/lib/onboarding/presence-build', () => ({
  advanceOnboardingPresenceBuild: mocks.advance,
  ONBOARDING_PRESENCE_BUILD_WORKFLOW_KIND: 'onboarding_presence_build',
}));

import { POST } from '@/app/api/onboarding/presence-build/route';

describe('existing onboarding poll source refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session.mockResolvedValue({
      user: { id: 'owner' },
      profile: { id: 'owned-profile' },
    });
    mocks.flag.mockResolvedValue(false);
  });
  it('keeps a slow source import pending without creating or advancing a speculative run', async () => {
    mocks.refresh.mockResolvedValue({
      conversationId: 'saved-chat',
      sourceReady: false,
      pendingSource: true,
    });
    const response = await POST();
    expect(await response.json()).toMatchObject({
      done: false,
      disabled: false,
      advanced: false,
    });
    expect(mocks.refresh).toHaveBeenCalledWith({
      userId: 'owner',
      profileId: 'owned-profile',
    });
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.advance).not.toHaveBeenCalled();
  });
  it('invalidates a mounted transcript even when the importer already refreshed its source action', async () => {
    mocks.refresh.mockResolvedValue({
      conversationId: 'saved-chat',
      sourceReady: true,
      pendingSource: false,
      updated: false,
    });
    const response = await POST();
    expect(await response.json()).toMatchObject({ done: true, advanced: true });
  });
  it('invalidates a stale source action when the owned release is no longer usable', async () => {
    mocks.refresh.mockResolvedValueOnce({
      sourceReady: false,
      pendingSource: false,
      updated: true,
    });
    expect(await (await POST()).json()).toMatchObject({
      done: true,
      advanced: true,
    });
  });

  it('keeps a failed source refresh soft and allows a later request to recover', async () => {
    mocks.refresh.mockRejectedValueOnce(new Error('temporary database error'));
    expect(await (await POST()).json()).toMatchObject({
      degraded: true,
      advanced: false,
    });
    mocks.refresh.mockResolvedValueOnce({
      sourceReady: true,
      pendingSource: false,
    });
    expect(await (await POST()).json()).toMatchObject({
      done: true,
      advanced: true,
    });
  });

  it('stops when there is no owned existing handoff instead of making a background chat', async () => {
    mocks.refresh.mockResolvedValue(null);
    expect(await (await POST()).json()).toMatchObject({
      done: true,
      advanced: false,
    });
  });
});
