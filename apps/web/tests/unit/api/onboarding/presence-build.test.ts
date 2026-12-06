import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCaptureError,
  mockGetAppFlagValue,
  mockGetSessionContext,
  mockGetSessionErrorResponse,
  mockAdvanceOnboardingPresenceBuild,
  mockDbSelect,
} = vi.hoisted(() => ({
  mockCaptureError: vi.fn(),
  mockGetAppFlagValue: vi.fn(),
  mockGetSessionContext: vi.fn(),
  mockGetSessionErrorResponse: vi.fn(),
  mockAdvanceOnboardingPresenceBuild: vi.fn(),
  mockDbSelect: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  getSessionContext: mockGetSessionContext,
}));

vi.mock('@/app/api/chat/session-error-response', () => ({
  getSessionErrorResponse: mockGetSessionErrorResponse,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/flags/server', () => ({
  getAppFlagValue: mockGetAppFlagValue,
}));

vi.mock('@/lib/db', () => ({
  db: { select: mockDbSelect },
}));

vi.mock('@/lib/onboarding/presence-build', () => ({
  advanceOnboardingPresenceBuild: mockAdvanceOnboardingPresenceBuild,
  ONBOARDING_PRESENCE_BUILD_WORKFLOW_KIND: 'onboarding_presence_build',
}));

describe('POST /api/onboarding/presence-build', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSessionErrorResponse.mockReturnValue(null);
  });

  it('checks the flag with the app user UUID, not the Better Auth clerkId sentinel', async () => {
    const appUserId = 'a1234567-1234-4123-8123-a12345678901';
    mockGetSessionContext.mockResolvedValueOnce({
      user: { id: appUserId, clerkId: 'ba:3xm01wPGi3L6xzxUemTG3IdZtKD957mL' },
      profile: { id: 'profile_123' },
    });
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
      { userId: appUserId }
    );
    expect(mockDbSelect).not.toHaveBeenCalled();
  }, 15_000);
});
