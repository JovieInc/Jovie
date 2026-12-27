import { vi } from 'vitest';

export function chainLimit(rows: unknown[]) {
  return {
    from: vi.fn().mockReturnValue({
      leftJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue(rows),
        }),
      }),
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue(rows),
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue(rows),
        }),
      }),
    }),
  };
}

export function chainLimitRejecting(error: Error) {
  return {
    from: vi.fn().mockReturnValue({
      leftJoin: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockRejectedValue(error),
        }),
      }),
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockRejectedValue(error),
      }),
    }),
  };
}

export function activeDbUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'db_user_1',
    email: 'artist@example.com',
    userStatus: 'active',
    isAdmin: false,
    isPro: false,
    deletedAt: null,
    waitlistEntryId: null,
    betterAuthUserId: 'ba_user_1',
    profileId: 'profile_1',
    profileUsername: 'artist',
    profileUsernameNormalized: 'artist',
    profileDisplayName: 'Artist Name',
    profileIsPublic: true,
    profileAvatarUrl: null,
    profileOnboardingCompletedAt: new Date('2026-01-01'),
    profileIsClaimed: true,
    ...overrides,
  };
}
