import { beforeEach, describe, expect, it, vi } from 'vitest';

// Hoist mocks before module resolution
const {
  mockCachedAuth,
  mockCaptureError,
  mockDbExecute,
  mockDbSelect,
  mockDbTransaction,
} = vi.hoisted(() => ({
  mockCachedAuth: vi.fn(),
  mockCaptureError: vi.fn(),
  mockDbExecute: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbTransaction: vi.fn(),
}));

// Mock cached auth
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockCachedAuth,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

// Mock database while preserving real RLS session helpers
vi.mock('@/lib/db', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/db')>();
  return {
    ...actual,
    db: {
      execute: mockDbExecute,
      select: mockDbSelect,
      transaction: mockDbTransaction,
    },
  };
});

// Mock schema
vi.mock('@/lib/db/schema', () => ({
  users: {},
  creatorProfiles: {},
}));

describe('@critical session.ts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDbExecute.mockResolvedValue(undefined);
    mockCaptureError.mockResolvedValue(undefined);
    // Mock transaction to invoke the callback with a mock tx object
    mockDbTransaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockTx = {
          execute: mockDbExecute,
          select: mockDbSelect,
          transaction: mockDbTransaction,
          update: vi.fn(),
          insert: vi.fn(),
          delete: vi.fn(),
        };
        return callback(mockTx);
      }
    );
  });

  describe('validateClerkUserId', () => {
    it('accepts valid Clerk user IDs', async () => {
      const { validateClerkUserId } = await import('@/lib/auth/session');

      // These should not throw
      expect(() => validateClerkUserId('user_123abc')).not.toThrow();
      expect(() => validateClerkUserId('user_ABC123')).not.toThrow();
      expect(() => validateClerkUserId('test-user_id')).not.toThrow();
      expect(() => validateClerkUserId('simple123')).not.toThrow();
    });

    it('rejects invalid characters', async () => {
      const { validateClerkUserId } = await import('@/lib/auth/session');

      expect(() => validateClerkUserId("user'; DROP TABLE--")).toThrow(
        'Invalid user ID format'
      );
      expect(() => validateClerkUserId('user<script>')).toThrow(
        'Invalid user ID format'
      );
      expect(() => validateClerkUserId('user\n\r')).toThrow(
        'Invalid user ID format'
      );
      expect(() => validateClerkUserId('user id with spaces')).toThrow(
        'Invalid user ID format'
      );
    });

    it('rejects overly long user IDs', async () => {
      const { validateClerkUserId } = await import('@/lib/auth/session');

      const longId = 'a'.repeat(256);
      expect(() => validateClerkUserId(longId)).toThrow('User ID too long');
    });

    it('accepts max length user IDs', async () => {
      const { validateClerkUserId } = await import('@/lib/auth/session');

      const maxId = 'a'.repeat(255);
      expect(() => validateClerkUserId(maxId)).not.toThrow();
    });
  });

  describe('getSessionSetupSql', () => {
    it('builds session setup SQL for a valid Clerk user ID', async () => {
      const { getSessionSetupSql } = await import('@/lib/auth/session');

      const sql = getSessionSetupSql('user_valid_123');

      expect(sql).toBeDefined();
    });

    it('throws for an empty Clerk user ID', async () => {
      const { getSessionSetupSql } = await import('@/lib/auth/session');

      expect(() => getSessionSetupSql('')).toThrow(
        'User ID must be a non-empty string'
      );
    });
  });

  describe('setupDbSession', () => {
    it('resets then sets session variables for provided clerkUserId', async () => {
      const { setupDbSession } = await import('@/lib/auth/session');

      const result = await setupDbSession('user_provided_123');

      expect(result.userId).toBe('user_provided_123');
      expect(mockDbExecute).toHaveBeenCalledTimes(1);

      const executedSql = mockDbExecute.mock.calls[0]?.[0];
      const queryText = JSON.stringify(executedSql);

      expect(queryText).toContain('app.clerk_user_id');
      expect(queryText).not.toContain('app.user_id');
      expect(queryText).toMatch(
        /set_config\('app\.clerk_user_id'.*false.*set_config\('app\.clerk_user_id'/
      );
    });

    it('throws when session-scoped set_config and fallback both fail', async () => {
      const { setupDbSession } = await import('@/lib/auth/session');

      mockDbExecute.mockRejectedValue(new Error('set_config unavailable'));

      await expect(setupDbSession('user_fallback_123')).rejects.toThrow(
        'set_config unavailable'
      );
      expect(mockDbExecute.mock.calls.length).toBeGreaterThanOrEqual(1);

      const queryText = JSON.stringify(mockDbExecute.mock.calls[0]?.[0]);
      expect(queryText).toContain("set_config('app.clerk_user_id'");
    });

    it('clears stale RLS session when no authenticated user and no clerkUserId', async () => {
      mockCachedAuth.mockResolvedValue({ userId: null });

      const { setupDbSession } = await import('@/lib/auth/session');

      const result = await setupDbSession();

      expect(result.userId).toBeNull();
      expect(mockDbExecute).toHaveBeenCalledTimes(1);

      const queryText = JSON.stringify(mockDbExecute.mock.calls[0]?.[0]);
      expect(queryText).toContain("set_config('app.clerk_user_id'");
      expect(queryText).toContain("''");
    });

    it('uses getCachedAuth when no clerkUserId provided', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'user_from_auth' });

      const { setupDbSession } = await import('@/lib/auth/session');

      const result = await setupDbSession();

      expect(result.userId).toBe('user_from_auth');
      expect(mockCachedAuth).toHaveBeenCalled();
    });

    it('returns null userId when not authenticated and no clerkUserId', async () => {
      mockCachedAuth.mockResolvedValue({ userId: null });

      const { setupDbSession } = await import('@/lib/auth/session');

      const result = await setupDbSession();
      expect(result.userId).toBeNull();
    });

    it('validates userId format', async () => {
      const { setupDbSession } = await import('@/lib/auth/session');

      await expect(setupDbSession("invalid'; DROP--")).rejects.toThrow(
        'Invalid user ID format'
      );
    });
  });

  describe('withDbSession', () => {
    it('executes operation with userId', async () => {
      const { withDbSession } = await import('@/lib/auth/session');

      const operation = vi.fn().mockResolvedValue('result');

      const result = await withDbSession(operation, {
        clerkUserId: 'user_123',
      });

      expect(operation).toHaveBeenCalledWith('user_123');
      expect(result).toBe('result');
    });

    it('uses getCachedAuth when no clerkUserId in options', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'user_from_auth' });

      const { withDbSession } = await import('@/lib/auth/session');

      const operation = vi.fn().mockResolvedValue('result');

      await withDbSession(operation);

      expect(operation).toHaveBeenCalledWith('user_from_auth');
    });
  });

  describe('withDbSessionTx', () => {
    it('executes operation within transaction', async () => {
      const { withDbSessionTx } = await import('@/lib/auth/session');

      const operation = vi.fn().mockResolvedValue('tx_result');

      const result = await withDbSessionTx(operation, {
        clerkUserId: 'user_123',
      });

      // The WebSocket driver supports real transactions.
      // Verify the transaction callback received a tx object and the userId.
      expect(mockDbTransaction).toHaveBeenCalledTimes(1);
      expect(operation).toHaveBeenCalledWith(
        expect.objectContaining({
          execute: expect.any(Function),
        }),
        'user_123'
      );
      expect(result).toBe('tx_result');
      const queryText = JSON.stringify(mockDbExecute.mock.calls[0]?.[0]);
      expect(queryText).toContain("set_config('app.clerk_user_id'");
      expect(queryText).toMatch(/true/);
    });

    it('fails closed when transaction-scoped set_config fails', async () => {
      const { withDbSessionTx } = await import('@/lib/auth/session');
      const { AUTH_RLS_SET_CONFIG_FAILED } = await import('@/lib/db');

      const operation = vi.fn();
      mockDbExecute.mockRejectedValueOnce(new Error('set_config unavailable'));

      await expect(
        withDbSessionTx(operation, { clerkUserId: 'user_123' })
      ).rejects.toThrow('set_config unavailable');

      expect(operation).not.toHaveBeenCalled();
      expect(mockDbExecute).toHaveBeenCalledTimes(1);
      const queryText = JSON.stringify(mockDbExecute.mock.calls[0]?.[0]);
      expect(queryText).toContain("set_config('app.clerk_user_id'");
      expect(queryText).not.toContain('SET LOCAL');
      expect(mockCaptureError).toHaveBeenCalledWith(
        'RLS set_config failed',
        expect.any(Error),
        expect.objectContaining({
          fingerprint: AUTH_RLS_SET_CONFIG_FAILED,
          error_class: AUTH_RLS_SET_CONFIG_FAILED,
          context: 'withDbSessionTx_set_config_failed',
          userId: 'user_123',
        })
      );
    });
  });

  describe('requireAuth', () => {
    it('returns userId when authenticated', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'user_123' });

      const { requireAuth } = await import('@/lib/auth/session');

      const result = await requireAuth();

      expect(result).toBe('user_123');
    });

    it('throws when not authenticated', async () => {
      mockCachedAuth.mockResolvedValue({ userId: null });

      const { requireAuth } = await import('@/lib/auth/session');

      await expect(requireAuth()).rejects.toThrow('Unauthorized');
    });
  });

  describe('getDbUser', () => {
    it('returns user when found', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      const mockUser = {
        id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        clerkId: 'clerk_123',
        email: 'test@example.com',
        isAdmin: false,
        isPro: true,
        userStatus: 'active',
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockUser]),
          }),
        }),
      });

      const { getDbUser } = await import('@/lib/auth/session');
      const result = await getDbUser();

      expect(result).toEqual(mockUser);
    });

    it('returns null when user not found', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const { getDbUser } = await import('@/lib/auth/session');
      const result = await getDbUser();

      expect(result).toBeNull();
    });

    it('uses provided clerkUserId', async () => {
      const mockUser = {
        id: 'db-user-456',
        clerkId: 'clerk_provided',
        email: 'provided@example.com',
        isAdmin: true,
        isPro: false,
        userStatus: 'active',
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([mockUser]),
          }),
        }),
      });

      const { getDbUser } = await import('@/lib/auth/session');
      const result = await getDbUser('clerk_provided');

      expect(result).toEqual(mockUser);
      expect(mockCachedAuth).not.toHaveBeenCalled();
    });
  });

  describe('getProfileByDbUserId', () => {
    it('returns profile when found', async () => {
      const onboardingDate = new Date();
      const mockQueryResult = {
        id: 'profile-123',
        username: 'testuser',
        usernameNormalized: 'testuser',
        displayName: 'Test User',
        avatarUrl: 'https://example.com/avatar.jpg',
        isPublic: true,
        isClaimed: true,
        onboardingCompletedAt: onboardingDate,
      };

      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([mockQueryResult]),
            }),
          }),
        }),
      });

      const { getProfileByDbUserId } = await import('@/lib/auth/session');
      const result = await getProfileByDbUserId(
        'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
      );

      expect(result).toEqual({
        ...mockQueryResult,
        isClaimed: true,
        proofPending: false,
      });
    });

    it('returns null when profile not found', async () => {
      mockDbSelect.mockReturnValue({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      });

      const { getProfileByDbUserId } = await import('@/lib/auth/session');
      const result = await getProfileByDbUserId(
        'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
      );

      expect(result).toBeNull();
    });
  });

  describe('getSessionContext', () => {
    // Helper to create mock for the single JOIN query used by getSessionContext
    const createJoinQueryMock = (result: unknown[]) => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue(result),
          }),
        }),
      }),
    });

    it('returns full context for active user', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      // The new implementation uses a single JOIN query returning combined data
      const mockJoinResult = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: true,
        userStatus: 'active',
        profileId: 'profile-123',
        profileUserId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        profileUsername: 'testuser',
        profileUsernameNormalized: 'testuser',
        profileDisplayName: 'Test User',
        profileAvatarUrl: null,
        profileIsPublic: true,
        profileIsClaimed: true,
        profileOnboardingCompletedAt: new Date(),
      };

      mockDbSelect.mockReturnValue(createJoinQueryMock([mockJoinResult]));

      const { getSessionContext } = await import('@/lib/auth/session');
      const result = await getSessionContext();

      expect(result.clerkUserId).toBe('clerk_123');
      expect(result.user.id).toBe('a1b2c3d4-e5f6-7890-abcd-ef1234567890');
      expect(result.user.clerkId).toBe('clerk_123');
      expect(result.profile?.id).toBe('profile-123');
    });

    it('throws when user not found and requireUser is true', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      mockDbSelect.mockReturnValue(createJoinQueryMock([]));

      const { getSessionContext } = await import('@/lib/auth/session');

      await expect(getSessionContext({ requireUser: true })).rejects.toThrow(
        'User not found'
      );
    });

    it('throws when profile not found and requireProfile is true', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      // User exists but no profile (profileId is null from LEFT JOIN)
      const mockJoinResult = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: null,
        profileUserId: null,
        profileUsername: null,
        profileUsernameNormalized: null,
        profileDisplayName: null,
        profileAvatarUrl: null,
        profileIsPublic: null,
        profileIsClaimed: null,
        profileOnboardingCompletedAt: null,
      };

      mockDbSelect.mockReturnValue(createJoinQueryMock([mockJoinResult]));

      const { getSessionContext } = await import('@/lib/auth/session');

      await expect(getSessionContext({ requireProfile: true })).rejects.toThrow(
        'Profile not found'
      );
    });

    it('returns null profile when not found and requireProfile is false', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      // User exists but no profile (profileId is null from LEFT JOIN)
      const mockJoinResultNoProfile = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: null,
        profileUserId: null,
        profileUsername: null,
        profileUsernameNormalized: null,
        profileDisplayName: null,
        profileAvatarUrl: null,
        profileIsPublic: null,
        profileIsClaimed: null,
        profileOnboardingCompletedAt: null,
      };

      mockDbSelect.mockReturnValue(
        createJoinQueryMock([mockJoinResultNoProfile])
      );

      const { getSessionContext } = await import('@/lib/auth/session');
      const result = await getSessionContext({ requireProfile: false });

      expect(result.profile).toBeNull();
    });
  });

  describe('getCurrentUserProfile', () => {
    // Helper to create mock for the single JOIN query
    const createJoinQueryMock = (result: unknown[]) => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue(result),
          }),
        }),
      }),
    });

    it('returns profile for authenticated user', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      const mockJoinResult = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: 'profile-123',
        profileUserId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        profileUsername: 'testuser',
        profileUsernameNormalized: 'testuser',
        profileDisplayName: 'Test User',
        profileAvatarUrl: null,
        profileIsPublic: true,
        profileIsClaimed: true,
        profileOnboardingCompletedAt: new Date(),
      };

      mockDbSelect.mockReturnValue(createJoinQueryMock([mockJoinResult]));

      const { getCurrentUserProfile } = await import('@/lib/auth/session');
      const result = await getCurrentUserProfile();

      expect(result?.id).toBe('profile-123');
      expect(result?.username).toBe('testuser');
    });

    it('returns null when no profile exists', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      const mockJoinResultNoProfile = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: null,
        profileUserId: null,
        profileUsername: null,
        profileUsernameNormalized: null,
        profileDisplayName: null,
        profileAvatarUrl: null,
        profileIsPublic: null,
        profileIsClaimed: null,
        profileOnboardingCompletedAt: null,
      };

      mockDbSelect.mockReturnValue(
        createJoinQueryMock([mockJoinResultNoProfile])
      );

      const { getCurrentUserProfile } = await import('@/lib/auth/session');
      const result = await getCurrentUserProfile();

      expect(result).toBeNull();
    });
  });

  describe('withSessionContext', () => {
    // Helper to create mock for the single JOIN query
    const createJoinQueryMock = (result: unknown[]) => ({
      from: vi.fn().mockReturnValue({
        leftJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue(result),
          }),
        }),
      }),
    });

    it('executes operation with session context', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      const mockJoinResult = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: null,
        profileUserId: null,
        profileUsername: null,
        profileUsernameNormalized: null,
        profileDisplayName: null,
        profileAvatarUrl: null,
        profileIsPublic: null,
        profileIsClaimed: null,
        profileOnboardingCompletedAt: null,
      };

      mockDbSelect.mockReturnValue(createJoinQueryMock([mockJoinResult]));

      const { withSessionContext } = await import('@/lib/auth/session');

      const operation = vi.fn().mockResolvedValue('operation_result');

      const result = await withSessionContext(operation);

      expect(operation).toHaveBeenCalledWith(
        expect.objectContaining({
          clerkUserId: 'clerk_123',
          user: expect.objectContaining({
            id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
            clerkId: 'clerk_123',
          }),
        })
      );
      expect(result).toBe('operation_result');
    });

    it('sets up RLS session before executing operation', async () => {
      mockCachedAuth.mockResolvedValue({ userId: 'clerk_123' });

      const mockJoinResult = {
        userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        userClerkId: 'clerk_123',
        userEmail: 'test@example.com',
        userIsAdmin: false,
        userIsPro: false,
        userStatus: 'active',
        profileId: null,
        profileUserId: null,
        profileUsername: null,
        profileUsernameNormalized: null,
        profileDisplayName: null,
        profileAvatarUrl: null,
        profileIsPublic: null,
        profileIsClaimed: null,
        profileOnboardingCompletedAt: null,
      };

      mockDbSelect.mockReturnValue(createJoinQueryMock([mockJoinResult]));

      const { withSessionContext } = await import('@/lib/auth/session');

      await withSessionContext(vi.fn().mockResolvedValue(null));

      // Should have called execute for setting session variables
      expect(mockDbExecute).toHaveBeenCalled();
    });
  });
});
