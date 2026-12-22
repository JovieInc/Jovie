import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetSession,
  mockGetAppUserByBetterAuthId,
  mockGetAppUserById,
  mockGetImpersonationState,
  mockCache,
  mockGetCachedDevTestAuthSession,
  mockBuildDevTestAuthCurrentUser,
  mockHeaders,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockGetAppUserByBetterAuthId: vi.fn(),
  mockGetAppUserById: vi.fn(),
  mockGetImpersonationState: vi.fn(),
  mockGetCachedDevTestAuthSession: vi.fn(),
  mockBuildDevTestAuthCurrentUser: vi.fn(),
  mockHeaders: vi.fn(),
  mockCache: vi.fn(<T extends (...args: never[]) => unknown>(fn: T) => {
    let hasValue = false;
    let value: ReturnType<T>;
    return ((...args: never[]) => {
      if (!hasValue) {
        hasValue = true;
        value = fn(...args) as ReturnType<T>;
      }
      return value;
    }) as T;
  }),
}));

vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    cache: mockCache,
  };
});

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('@/lib/auth/better-auth', () => ({
  auth: {
    api: {
      getSession: mockGetSession,
    },
  },
}));

vi.mock('@/lib/auth/app-user', () => ({
  getAppUserByBetterAuthId: mockGetAppUserByBetterAuthId,
  getAppUserById: mockGetAppUserById,
}));

vi.mock('@/lib/admin/impersonation', () => ({
  getImpersonationState: mockGetImpersonationState,
}));

vi.mock('@/lib/auth/dev-test-auth.server', () => ({
  getCachedDevTestAuthSession: mockGetCachedDevTestAuthSession,
  buildDevTestAuthCurrentUser: mockBuildDevTestAuthCurrentUser,
}));

vi.mock('@/lib/sentry/set-user-context', () => ({
  attachSentryContext: vi.fn(),
}));

describe('cached auth utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    mockHeaders.mockResolvedValue(new Headers());
    mockGetCachedDevTestAuthSession.mockResolvedValue(null);
    mockGetImpersonationState.mockResolvedValue(null);
    mockBuildDevTestAuthCurrentUser.mockImplementation(session => ({
      id: session.clerkUserId,
      username: session.username,
      fullName: session.fullName,
      primaryEmailAddress: { emailAddress: session.email },
      emailAddresses: [{ emailAddress: session.email }],
      imageUrl: null,
      firstName: null,
      lastName: null,
    }));
  });

  describe('getCachedAuth', () => {
    it('returns the app user id from a Better Auth session', async () => {
      mockGetSession.mockResolvedValue({
        user: { id: 'ba_user_1' },
        session: { id: 'sess_abc' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({ id: 'user_123' });

      const { getCachedAuth } = await import('@/lib/auth/cached');
      const result = await getCachedAuth();

      expect(result).toEqual({
        userId: 'user_123',
        sessionId: 'sess_abc',
        orgId: null,
      });
      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockGetSession.mock.calls[0]?.[0]?.query).toBeUndefined();
    });

    it('reuses a fresh session read later in the same request', async () => {
      mockGetSession.mockResolvedValue({
        user: { id: 'ba_user_fresh' },
        session: { id: 'sess_fresh' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({ id: 'user_fresh' });

      const { getCachedAuth, getFreshAuth } = await import('@/lib/auth/cached');
      const fresh = await getFreshAuth();
      const cached = await getCachedAuth();

      expect(fresh).toEqual(cached);
      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockGetSession.mock.calls[0]?.[0]?.query).toEqual({
        disableCookieCache: true,
      });
    });

    it('deduplicates multiple calls within the same request', async () => {
      mockGetSession.mockResolvedValue({
        user: { id: 'ba_user_1' },
        session: { id: 'sess_dedupe' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({ id: 'user_dedupe' });

      const { getCachedAuth } = await import('@/lib/auth/cached');
      const [result1, result2, result3] = await Promise.all([
        getCachedAuth(),
        getCachedAuth(),
        getCachedAuth(),
      ]);

      expect(result1).toEqual(result2);
      expect(result2).toEqual(result3);
      expect(mockGetSession).toHaveBeenCalledTimes(1);
    });

    it('uses the test-auth bypass session when present', async () => {
      mockGetCachedDevTestAuthSession.mockResolvedValue({
        dbUserId: 'user_hdr',
        clerkUserId: 'ba_user_hdr',
        email: 'hdr@example.com',
        username: 'hdr',
        fullName: 'Hdr',
        isAdmin: false,
        persona: 'creator',
        profilePath: '/hdr',
      });

      const { getCachedAuth } = await import('@/lib/auth/cached');
      const result = await getCachedAuth();

      expect(result.userId).toBe('user_hdr');
      expect(mockGetSession).not.toHaveBeenCalled();
    });

    it('returns the impersonated effective user while retaining the admin actor', async () => {
      mockGetSession.mockResolvedValue({
        user: { id: 'ba_admin' },
        session: { id: 'sess_admin' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({
        id: 'user_admin',
        userStatus: 'active',
        deletedAt: null,
      });
      mockGetImpersonationState.mockResolvedValue({
        actorUserId: 'user_admin',
        effectiveUserId: 'user_target',
      });
      mockGetAppUserById.mockResolvedValue({
        id: 'user_target',
        betterAuthUserId: 'ba_target',
        email: 'target@example.com',
        name: 'Target Creator',
        userStatus: 'active',
        deletedAt: null,
      });

      const { getCachedAuth } = await import('@/lib/auth/cached');
      await expect(getCachedAuth()).resolves.toEqual({
        userId: 'user_target',
        actorUserId: 'user_admin',
        sessionId: 'sess_admin',
        orgId: null,
      });
      expect(mockGetImpersonationState).toHaveBeenCalledWith('user_admin');
    });

    it.each([
      ['banned', null],
      ['suspended', null],
      ['active', new Date('2026-07-22T00:00:00Z')],
    ])(
      'fails closed for a %s app user even when Better Auth returns a cached session',
      async (userStatus, deletedAt) => {
        mockGetSession.mockResolvedValue({
          user: { id: 'ba_blocked' },
          session: { id: 'sess_cached' },
        });
        mockGetAppUserByBetterAuthId.mockResolvedValue({
          id: 'user_blocked',
          userStatus,
          deletedAt,
        });

        const { getCachedAuth } = await import('@/lib/auth/cached');
        await expect(getCachedAuth()).resolves.toEqual({
          userId: null,
          sessionId: null,
          orgId: null,
        });
      }
    );
  });

  describe('getSessionUserSeed', () => {
    it('returns the browser session identity without a second session read', async () => {
      mockGetSession.mockResolvedValue({
        user: {
          id: 'ba_user_1',
          email: 'tim@jov.ie',
          emailVerified: true,
          name: 'Tim White',
          image: 'https://cdn.jov.ie/tim.png',
          phoneNumber: '+15550100',
        },
        session: { id: 'sess_abc', token: 'secret-token' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({ id: 'user_123' });

      const { getCachedAuth, getSessionUserSeed } = await import(
        '@/lib/auth/cached'
      );
      await getCachedAuth();

      await expect(getSessionUserSeed()).resolves.toEqual({
        id: 'ba_user_1',
        email: 'tim@jov.ie',
        emailVerified: true,
        name: 'Tim White',
        image: 'https://cdn.jov.ie/tim.png',
      });
      expect(mockGetSession).toHaveBeenCalledTimes(1);
    });

    it('returns null when signed out and when the read fails', async () => {
      mockGetSession.mockResolvedValueOnce(null);
      const { getSessionUserSeed } = await import('@/lib/auth/cached');
      await expect(getSessionUserSeed()).resolves.toBeNull();

      mockHeaders.mockRejectedValueOnce(new Error('session store down'));
      await expect(getSessionUserSeed()).resolves.toBeNull();
    });
  });

  describe('getOptionalAuth', () => {
    it('returns null auth when outside a request scope', async () => {
      mockGetSession.mockRejectedValue(
        new Error('headers() expects to be called in a request scope')
      );

      const { getOptionalAuth } = await import('@/lib/auth/cached');
      await expect(getOptionalAuth()).resolves.toEqual({
        userId: null,
        sessionId: null,
        orgId: null,
      });
    });

    it('rethrows unrelated auth errors', async () => {
      mockGetSession.mockRejectedValue(new Error('redis unavailable'));

      const { getOptionalAuth } = await import('@/lib/auth/cached');
      await expect(getOptionalAuth()).rejects.toThrow('redis unavailable');
    });
  });

  describe('getFreshAuth', () => {
    it('bypasses the cookie cache', async () => {
      mockGetSession.mockResolvedValue({
        user: { id: 'ba_user_fresh' },
        session: { id: 'sess_fresh' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({ id: 'user_fresh' });

      const { getFreshAuth } = await import('@/lib/auth/cached');
      await expect(getFreshAuth()).resolves.toEqual({
        userId: 'user_fresh',
        sessionId: 'sess_fresh',
        orgId: null,
      });
      expect(mockGetSession).toHaveBeenCalledWith(
        expect.objectContaining({
          query: { disableCookieCache: true },
        })
      );
    });
  });

  describe('getCachedCurrentUser', () => {
    it('returns a synthetic user in test bypass mode', async () => {
      mockGetCachedDevTestAuthSession.mockResolvedValue({
        dbUserId: 'db_1',
        clerkUserId: 'ba_1',
        email: 'creator@example.com',
        username: 'creator',
        fullName: 'Creator Example',
        isAdmin: false,
        persona: 'creator',
        profilePath: '/creator',
      });

      const { getCachedCurrentUser } = await import('@/lib/auth/cached');
      const user = await getCachedCurrentUser();

      expect(user?.id).toBe('ba_1');
      expect(user?.primaryEmailAddress?.emailAddress).toBe(
        'creator@example.com'
      );
      expect(mockGetSession).not.toHaveBeenCalled();
    });

    it('reads the current user through the cookie cache', async () => {
      mockGetSession.mockResolvedValue({
        user: {
          id: 'ba_user_1',
          email: 'reader@example.com',
          name: 'Reader',
          image: null,
        },
        session: { id: 'sess_reader' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({
        id: 'user_reader',
        userStatus: 'active',
        deletedAt: null,
      });

      const { getCachedCurrentUser } = await import('@/lib/auth/cached');
      const user = await getCachedCurrentUser();

      expect(user?.primaryEmailAddress?.emailAddress).toBe(
        'reader@example.com'
      );
      expect(mockGetSession.mock.calls[0]?.[0]?.query).toBeUndefined();
    });

    it.each([true, false, undefined])(
      'projects trusted email verification %s from a fresh session',
      async emailVerified => {
        mockGetSession.mockResolvedValue({
          user: {
            id: 'ba_reader',
            email: 'reader@example.com',
            emailVerified,
            name: 'Reader',
          },
          session: { id: 'sess_reader' },
        });
        mockGetAppUserByBetterAuthId.mockResolvedValue({
          id: 'user_reader',
          userStatus: 'active',
          deletedAt: null,
        });
        const { getCachedCurrentUser } = await import('@/lib/auth/cached');
        expect(
          (await getCachedCurrentUser({ session: 'fresh' }))?.emailVerified
        ).toBe(emailVerified === true);
        expect(mockGetSession.mock.calls[0]?.[0]?.query).toEqual({
          disableCookieCache: true,
        });
      }
    );

    it('returns the effective Better Auth identity during impersonation', async () => {
      mockGetSession.mockResolvedValue({
        user: {
          id: 'ba_admin',
          email: 'admin@example.com',
          name: 'Admin',
          image: null,
        },
        session: { id: 'sess_admin' },
      });
      mockGetAppUserByBetterAuthId.mockResolvedValue({
        id: 'user_admin',
        userStatus: 'active',
        deletedAt: null,
      });
      mockGetImpersonationState.mockResolvedValue({
        actorUserId: 'user_admin',
        effectiveUserId: 'user_target',
      });
      mockGetAppUserById.mockResolvedValue({
        id: 'user_target',
        betterAuthUserId: 'ba_target',
        email: 'target@example.com',
        name: 'Target Creator',
        userStatus: 'active',
        deletedAt: null,
      });

      const { getCachedCurrentUser } = await import('@/lib/auth/cached');
      const user = await getCachedCurrentUser();

      expect(user?.id).toBe('ba_target');
      expect(user?.primaryEmailAddress?.emailAddress).toBe(
        'target@example.com'
      );
    });
  });
});
