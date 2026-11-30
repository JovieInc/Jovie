import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  transaction: vi.fn(),
  handoff: vi.fn(),
}));
vi.mock('@/lib/auth/profile-access', () => ({
  getExactProfileAccess: mocks.access,
}));
vi.mock('@/lib/auth/session', () => ({ withDbSessionTx: mocks.transaction }));
vi.mock('@/lib/db/onboarding-first-action', () => ({
  ensureOnboardingFirstAction: mocks.handoff,
}));

import { refreshExistingOnboardingFirstAction } from './refresh-onboarding-first-action';

const input = { userId: 'owner', profileId: 'owned-profile' };

describe('refresh existing onboarding first action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.access.mockResolvedValue({ ok: true, ownerUserId: input.userId });
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => [{ displayName: 'Artist', spotifyId: 'real-artist' }],
          }),
        }),
      }),
    };
    mocks.transaction.mockImplementation(callback => callback(tx));
    mocks.handoff.mockResolvedValue({
      sourceReady: false,
      sourceSupported: true,
    });
  });
  it('pins the exact owner/profile and requests only an existing marked handoff', async () => {
    expect(await refreshExistingOnboardingFirstAction(input)).toMatchObject({
      pendingSource: true,
    });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), {
      clerkUserId: input.userId,
    });
    expect(mocks.handoff).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ...input,
        existingOnly: true,
        initialReply: '',
        onboardingSessionId: null,
      })
    );
  });
  it('does not mutate another actor or manager profile in the background', async () => {
    mocks.access.mockResolvedValueOnce({
      ok: true,
      ownerUserId: 'other-owner',
    });
    expect(await refreshExistingOnboardingFirstAction(input)).toBeNull();
    expect(mocks.handoff).not.toHaveBeenCalled();
  });
  it('does not manufacture a handoff for an imported source without an existing one', async () => {
    mocks.handoff.mockResolvedValueOnce(null);
    expect(await refreshExistingOnboardingFirstAction(input)).toBeNull();
  });
});
