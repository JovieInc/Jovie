import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRevenueFailure = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockRevenueFailure,
}));

/**
 * Better Auth critical gate coverage.
 * Replaces the Clerk-era suite: identity comes from auth.api.getSession /
 * getCachedDevTestAuthSession / knownClerkUserId (app users.id UUID).
 */

const {
  mockGetSession,
  mockGetCachedDevTestAuthSession,
  mockDbSelect,
  mockDbInsert,
  mockIsWaitlistGateEnabled,
  mockResolveProfileState,
  mockCheckUserStatus,
  mockNormalizeEmail,
  mockCaptureError,
  mockCaptureCriticalError,
  mockEq,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockGetCachedDevTestAuthSession: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  mockIsWaitlistGateEnabled: vi.fn().mockResolvedValue(false),
  mockResolveProfileState: vi.fn(),
  mockCheckUserStatus: vi.fn(),
  mockNormalizeEmail: vi.fn((e: string) => e?.toLowerCase().trim() ?? e),
  mockCaptureError: vi.fn().mockResolvedValue(undefined),
  mockCaptureCriticalError: vi.fn().mockResolvedValue(undefined),
  mockEq: vi.fn((_column: unknown, value: unknown) => ({ eq: value })),
}));

vi.mock('server-only', () => ({}));

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock('@/lib/auth/better-auth', () => ({
  auth: {
    api: {
      getSession: mockGetSession,
    },
  },
}));

vi.mock('@/lib/auth/dev-test-auth.server', () => ({
  getCachedDevTestAuthSession: mockGetCachedDevTestAuthSession,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
    insert: mockDbInsert,
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    id: 'users.id',
    clerkId: 'users.clerkId',
    betterAuthUserId: 'users.betterAuthUserId',
    email: 'users.email',
    userStatus: 'users.userStatus',
    isAdmin: 'users.isAdmin',
    isPro: 'users.isPro',
    deletedAt: 'users.deletedAt',
    waitlistEntryId: 'users.waitlistEntryId',
    updatedAt: 'users.updatedAt',
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'creatorProfiles.id',
    userId: 'creatorProfiles.userId',
    username: 'creatorProfiles.username',
    usernameNormalized: 'creatorProfiles.usernameNormalized',
    displayName: 'creatorProfiles.displayName',
    isPublic: 'creatorProfiles.isPublic',
    onboardingCompletedAt: 'creatorProfiles.onboardingCompletedAt',
    isClaimed: 'creatorProfiles.isClaimed',
  },
}));

vi.mock('@/lib/db/schema/waitlist', () => ({
  waitlistEntries: {
    id: 'waitlistEntries.id',
    email: 'waitlistEntries.email',
    status: 'waitlistEntries.status',
  },
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
  captureCriticalError: mockCaptureCriticalError,
}));

vi.mock('@/lib/utils/email', () => ({
  normalizeEmail: mockNormalizeEmail,
  isInternalOrTestAccountEmail: () => false,
  INTERNAL_ACCOUNT_EMAIL_SQL_PATTERN: '$^',
}));

vi.mock('@/lib/auth/profile-state-resolver', () => ({
  resolveProfileState: mockResolveProfileState,
}));

vi.mock('@/lib/auth/status-checker', () => ({
  checkUserStatus: mockCheckUserStatus,
}));

vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: mockIsWaitlistGateEnabled,
}));

vi.mock('drizzle-orm', () => ({
  eq: mockEq,
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      sql: strings,
      values,
    }),
    { raw: vi.fn() }
  ),
  desc: vi.fn(col => ({ desc: col })),
}));

vi.mock('@sentry/nextjs', () => ({
  getClient: vi.fn(() => undefined),
  addBreadcrumb: vi.fn(),
}));

vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    // Disable request memoization so each call is independent in tests
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

import { getAuthenticatedAuthEntryRedirectFromParams } from '@/lib/auth/access-route-redirect';
import { CanonicalUserState, resolveUserState } from '@/lib/auth/gate';

function chainLimit(rows: unknown[]) {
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

function chainLimitRejecting(error: Error) {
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

function activeDbUser(overrides: Record<string, unknown> = {}) {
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

describe('@critical gate.ts (Better Auth)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCachedDevTestAuthSession.mockResolvedValue(null);
    mockIsWaitlistGateEnabled.mockResolvedValue(false);
    mockCheckUserStatus.mockReturnValue({
      isBlocked: false,
      blockedState: null,
      redirectTo: null,
    });
  });

  it('keeps /signin open after session revocation despite a cached identity', async () => {
    mockGetSession.mockImplementation(async ({ query }) =>
      query?.disableCookieCache
        ? null
        : { user: { id: 'ba_user_1', email: 'artist@example.com' } }
    );
    mockDbSelect.mockReturnValue(
      chainLimit([activeDbUser({ profileIsPublic: false })])
    );
    const result = await resolveUserState({ createDbUserIfMissing: false });
    expect(result.state).toBe(CanonicalUserState.UNAUTHENTICATED);
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it('sends a signed-in paid artist waiting on proof from /signin to /app', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
    mockDbSelect.mockReturnValue(
      chainLimit([
        activeDbUser({
          isPro: true,
          profileIsPublic: false,
          profileSettings: {
            claimVerification: {
              schema: 'jovie-claim-verification/v1',
              status: 'pending_verification',
              spotifyArtistId: 'artist',
              requestedAt: '2026-01-01T00:00:00Z',
              reach: {},
            },
          },
        }),
      ])
    );
    const result = await resolveUserState({ createDbUserIfMissing: false });
    expect(result.state).toBe(CanonicalUserState.ACTIVE);
    expect(result.context.isPro).toBe(true);
    expect(
      getAuthenticatedAuthEntryRedirectFromParams(
        result.state,
        {},
        {
          isPaidSubscriber: result.context.isPro,
        }
      )
    ).toBe('/app');
  });

  it('returns UNAUTHENTICATED without starting an unused waitlist lookup when Better Auth has no session', async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.UNAUTHENTICATED);
    expect(result.clerkUserId).toBeNull();
    expect(result.dbUserId).toBeNull();
    expect(result.redirectTo).toBe('/signin');
    expect(mockIsWaitlistGateEnabled).not.toHaveBeenCalled();
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it('does not orphan a waitlist lookup when session resolution fails', async () => {
    mockGetSession.mockRejectedValue(new Error('session lookup unavailable'));

    await expect(resolveUserState()).resolves.toMatchObject({
      state: CanonicalUserState.UNAUTHENTICATED,
      redirectTo: '/signin',
    });
    expect(mockIsWaitlistGateEnabled).not.toHaveBeenCalled();
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it('does not orphan a waitlist lookup when the known app identity lookup fails', async () => {
    const error = new Error('connection terminated due to connection timeout');
    mockDbSelect.mockReturnValue(chainLimitRejecting(error));

    await expect(
      resolveUserState({ knownClerkUserId: 'app_user_unavailable' })
    ).rejects.toBe(error);
    expect(mockIsWaitlistGateEnabled).not.toHaveBeenCalled();
    expect(mockDbSelect).toHaveBeenCalledTimes(1);
  });

  it('returns ACTIVE for a fully set up BA user with complete profile', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
    mockDbSelect.mockReturnValue(chainLimit([activeDbUser()]));

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.ACTIVE);
    expect(result.clerkUserId).toBe('ba_user_1');
    expect(result.dbUserId).toBe('db_user_1');
    expect(result.profileId).toBe('profile_1');
  });

  it('looks up a bypass actor by Better Auth id rather than app user id', async () => {
    mockGetCachedDevTestAuthSession.mockResolvedValue({
      dbUserId: '00000000-0000-4000-8000-000000000101',
      clerkUserId: 'ba_user_1',
      email: 'artist@example.com',
    });
    mockDbSelect.mockReturnValue(chainLimit([activeDbUser()]));

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.ACTIVE);
    expect(result.clerkUserId).toBe('ba_user_1');
    expect(result.dbUserId).toBe('db_user_1');
    expect(mockEq).toHaveBeenCalledWith('users.betterAuthUserId', 'ba_user_1');
    expect(mockEq).not.toHaveBeenCalledWith(
      'users.betterAuthUserId',
      '00000000-0000-4000-8000-000000000101'
    );
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it('returns NEEDS_ONBOARDING when profile is incomplete', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
    mockDbSelect.mockReturnValue(
      chainLimit([
        activeDbUser({
          profileId: null,
          profileOnboardingCompletedAt: null,
          profileIsClaimed: false,
        }),
      ])
    );
    mockResolveProfileState.mockReturnValue({
      state: CanonicalUserState.NEEDS_ONBOARDING,
      profileId: null,
      redirectTo: '/start?fresh_signup=true',
    });

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.NEEDS_ONBOARDING);
    expect(result.redirectTo).toContain('/start');
  });

  it('routes a provisioned pending user without a receipt back to /start', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
    mockIsWaitlistGateEnabled.mockResolvedValue(true);
    mockDbSelect.mockReturnValue(
      chainLimit([
        activeDbUser({
          userStatus: 'waitlist_pending',
          waitlistEntryId: null,
          profileId: null,
        }),
      ])
    );

    const result = await resolveUserState({ createDbUserIfMissing: false });

    expect(result.state).toBe(CanonicalUserState.NEEDS_WAITLIST_SUBMISSION);
    expect(result.redirectTo).toContain('/start');
  });

  it('keeps a durable pending receipt gated after the launch gate opens', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'artist@example.com' },
      session: { id: 'sess_1' },
    });
    mockDbSelect.mockReturnValue(
      chainLimit([
        activeDbUser({
          userStatus: 'waitlist_pending',
          waitlistEntryId: 'entry-1',
          profileId: null,
        }),
      ])
    );

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.WAITLIST_PENDING);
    expect(result.redirectTo).toBe('/waitlist');
  });

  it('returns BANNED when status-checker marks the user blocked', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_user_1', email: 'banned@example.com' },
      session: { id: 'sess_1' },
    });
    mockDbSelect.mockReturnValue(
      chainLimit([activeDbUser({ userStatus: 'banned' })])
    );
    mockCheckUserStatus.mockReturnValue({
      isBlocked: true,
      blockedState: CanonicalUserState.BANNED,
      redirectTo: '/unavailable',
    });

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.BANNED);
    expect(result.redirectTo).toBe('/unavailable');
  });

  it('uses knownClerkUserId as app users.id and skips getSession', async () => {
    mockDbSelect
      // first: resolveAuthIdentity knownAppUserId lookup
      .mockReturnValueOnce(
        chainLimit([
          {
            betterAuthUserId: 'ba_user_1',
            email: 'artist@example.com',
          },
        ])
      )
      // second: loadAuthGateRecord join
      .mockReturnValueOnce(chainLimit([activeDbUser()]));

    const result = await resolveUserState({
      knownClerkUserId: 'db_user_1',
    });

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(result.state).toBe(CanonicalUserState.ACTIVE);
    expect(result.dbUserId).toBe('db_user_1');
  });

  it('keeps a synthetic creator-ready test session on its Better Auth identity when the shell passes its cached id', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    mockGetCachedDevTestAuthSession.mockResolvedValue({
      // Secretless capture has no app users row. `cached.ts` therefore
      // exposes the BA id here while the auth gate must select its synthetic
      // ACTIVE fallback below.
      dbUserId: 'ba_creator_ready',
      clerkUserId: 'ba_creator_ready',
      email: 'browse-ready+clerk_test@jov.ie',
      persona: 'creator-ready',
    });
    mockDbSelect.mockReturnValue(
      chainLimitRejecting(new Error('database unavailable in visual capture'))
    );

    const result = await resolveUserState({
      knownClerkUserId: 'ba_creator_ready',
    });

    expect(result).toMatchObject({
      state: CanonicalUserState.ACTIVE,
      clerkUserId: 'ba_creator_ready',
      dbUserId: '00000000-0000-4000-8000-000000000101',
    });
    expect(mockEq).toHaveBeenCalledWith(
      'users.betterAuthUserId',
      'ba_creator_ready'
    );
    expect(mockEq).not.toHaveBeenCalledWith('users.id', 'ba_creator_ready');
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it('keeps the synthetic visual-capture session when waitlist gate lookup throws', async () => {
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    mockGetCachedDevTestAuthSession.mockResolvedValue({
      dbUserId: 'ba_creator_ready',
      clerkUserId: 'ba_creator_ready',
      email: 'browse-ready+clerk_test@jov.ie',
      persona: 'creator-ready',
    });
    mockIsWaitlistGateEnabled.mockRejectedValue(
      new Error('database unavailable in visual capture')
    );
    mockDbSelect.mockReturnValue(
      chainLimitRejecting(new Error('database unavailable in visual capture'))
    );

    const result = await resolveUserState({
      knownClerkUserId: 'ba_creator_ready',
    });

    expect(result).toMatchObject({
      state: CanonicalUserState.ACTIVE,
      clerkUserId: 'ba_creator_ready',
      dbUserId: '00000000-0000-4000-8000-000000000101',
    });
  });

  it('keeps the synthetic visual-capture session when waitlist gate lookup throws (JOV-7126 producer, no NEXT_PUBLIC_E2E_MODE)', async () => {
    // The screen-certification producer (JOV-7126) is a second secretless
    // capture caller. It authenticates via the server-only
    // E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH signal instead of the client-inlined
    // NEXT_PUBLIC_E2E_MODE flag PR visual review uses, so it must not need
    // NEXT_PUBLIC_E2E_MODE to reach the same fallback.
    vi.stubEnv('E2E_USE_TEST_AUTH_BYPASS', '1');
    vi.stubEnv('E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    mockGetCachedDevTestAuthSession.mockResolvedValue({
      dbUserId: 'ba_admin',
      clerkUserId: 'ba_admin',
      email: 'browse-admin+clerk_test@jov.ie',
      persona: 'admin',
      isAdmin: true,
    });
    mockIsWaitlistGateEnabled.mockRejectedValue(
      new Error('database unavailable in visual capture')
    );
    mockDbSelect.mockReturnValue(
      chainLimitRejecting(new Error('database unavailable in visual capture'))
    );

    const result = await resolveUserState({
      knownClerkUserId: 'ba_admin',
    });

    expect(result).toMatchObject({
      state: CanonicalUserState.ACTIVE,
      clerkUserId: 'ba_admin',
      dbUserId: '00000000-0000-4000-8000-000000000101',
    });
  });

  it('reports blocked returning access when its database read fails', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_live', email: 'live@example.com' },
      session: { id: 'sess_live' },
    });
    const error = new Error('database unavailable');
    mockDbSelect.mockReturnValue(chainLimitRejecting(error));
    await expect(resolveUserState()).rejects.toBe(error);
    expect(mockRevenueFailure).toHaveBeenCalledExactlyOnceWith({
      stage: 'returning_access',
      severity: 'blocked',
      userId: undefined,
      error,
    });
  });

  it('still fails closed when waitlist gate lookup throws outside E2E fallback', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_live', email: 'live@example.com' },
      session: { id: 'sess_live' },
    });
    const error = new Error('database unavailable');
    mockIsWaitlistGateEnabled.mockRejectedValue(error);
    mockDbSelect.mockReturnValue(chainLimit([activeDbUser()]));

    await expect(resolveUserState()).rejects.toThrow('database unavailable');
    expect(mockRevenueFailure).toHaveBeenCalledExactlyOnceWith({
      stage: 'returning_access',
      severity: 'blocked',
      userId: undefined,
      error,
    });
  });

  it('creates a DB user when waitlist gate is disabled and no waitlist entry exists', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_new_user', email: 'new@example.com' },
      session: { id: 'sess_new' },
    });
    mockIsWaitlistGateEnabled.mockResolvedValue(false);

    mockDbSelect
      // loadAuthGateRecord: no existing DB user
      .mockReturnValueOnce(chainLimit([]))
      // createUserWithRetry: no existing row for betterAuthUserId
      .mockReturnValueOnce(chainLimit([]))
      // post-create status read
      .mockReturnValueOnce(
        chainLimit([{ userStatus: 'waitlist_approved', deletedAt: null }])
      );

    mockDbInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoUpdate: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'new_db_user_1' }]),
        }),
      }),
    });

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.NEEDS_ONBOARDING);
    expect(result.redirectTo).toBe('/start?fresh_signup=true');
    expect(result.dbUserId).toBe('new_db_user_1');
    expect(mockDbInsert).toHaveBeenCalled();
  });

  it('recovers to /start when gate is enabled and user has no waitlist entry', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_waitlist', email: 'waitlist@example.com' },
      session: { id: 'sess_waitlist' },
    });
    mockIsWaitlistGateEnabled.mockResolvedValue(true);

    const waitlistLookupChain = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
    };

    mockDbSelect
      // loadAuthGateRecord: no existing DB user
      .mockReturnValueOnce(chainLimit([]))
      // checkWaitlistAccessInternal: no waitlist entry
      .mockReturnValueOnce(waitlistLookupChain);

    const result = await resolveUserState();

    expect(result.state).toBe(CanonicalUserState.NEEDS_WAITLIST_SUBMISSION);
    expect(result.redirectTo).toBe('/start?fresh_signup=true');
    expect(result.dbUserId).toBeNull();
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it('prefetches waitlist gate before the auth gate DB query finishes', async () => {
    mockGetSession.mockResolvedValue({
      user: { id: 'ba_parallel', email: 'p@example.com' },
      session: { id: 'sess_p' },
    });

    const callOrder: string[] = [];
    mockIsWaitlistGateEnabled.mockImplementation(async () => {
      callOrder.push('gate');
      return false;
    });

    mockDbSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockImplementation(async () => {
              callOrder.push('db');
              return [activeDbUser({ betterAuthUserId: 'ba_parallel' })];
            }),
          }),
        }),
      }),
    });

    await resolveUserState();

    expect(callOrder).toEqual(['gate', 'db']);
  });
});
