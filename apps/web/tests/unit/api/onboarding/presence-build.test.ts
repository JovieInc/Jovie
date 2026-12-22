import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetSessionContext,
  mockGetSessionErrorResponse,
  mockGetAppFlagValue,
  mockAdvanceOnboardingPresenceBuild,
  mockCaptureError,
  mockDbLimit,
} = vi.hoisted(() => ({
  mockGetSessionContext: vi.fn(),
  mockGetSessionErrorResponse: vi.fn(),
  mockGetAppFlagValue: vi.fn(),
  mockAdvanceOnboardingPresenceBuild: vi.fn(),
  mockCaptureError: vi.fn(),
  mockDbLimit: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mockGetSessionContext,
}));

vi.mock('@/app/api/chat/session-error-response', () => ({
  getSessionErrorResponse: mockGetSessionErrorResponse,
}));

vi.mock('@/lib/flags/server', () => ({
  getAppFlagValue: mockGetAppFlagValue,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/onboarding/presence-build', () => ({
  advanceOnboardingPresenceBuild: mockAdvanceOnboardingPresenceBuild,
  ONBOARDING_PRESENCE_BUILD_WORKFLOW_KIND: 'onboarding_presence_build',
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({ limit: mockDbLimit })),
        })),
      })),
    })),
  },
}));

const APP_USER_ID = 'a1234567-1234-4123-8123-a12345678901';

describe('POST /api/onboarding/presence-build', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionContext.mockResolvedValue({
      user: { id: APP_USER_ID, clerkId: 'ba:better-auth-user' },
      profile: { id: 'profile_123' },
    });
    mockGetSessionErrorResponse.mockReturnValue(null);
    mockDbLimit.mockResolvedValue([]);
  });

  it('checks the kill-switch flag with the app user UUID, not the auth provider id', async () => {
    mockGetAppFlagValue.mockResolvedValueOnce(false);

    const { POST } = await import('@/app/api/onboarding/presence-build/route');
    const response = await POST();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      disabled: true,
      done: true,
      advanced: false,
    });
    expect(mockGetAppFlagValue).toHaveBeenCalledWith(
      'ONBOARDING_WOW_TASK_QUEUE',
      { userId: APP_USER_ID }
    );
  }, 15_000);

  it('reports a missing run when the flag is enabled and no workflow exists', async () => {
    mockGetAppFlagValue.mockResolvedValueOnce(true);

    const { POST } = await import('@/app/api/onboarding/presence-build/route');
    const response = await POST();

    await expect(response.json()).resolves.toEqual({
      ok: true,
      done: true,
      advanced: false,
      missing: true,
    });
    expect(mockGetAppFlagValue).toHaveBeenCalledWith(
      'ONBOARDING_WOW_TASK_QUEUE',
      { userId: APP_USER_ID }
    );
    expect(mockAdvanceOnboardingPresenceBuild).not.toHaveBeenCalled();
  });
});
