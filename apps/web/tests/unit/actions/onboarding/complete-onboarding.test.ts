import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  cookieSetMock,
  cookieJar,
  cookieDeleteMock,
  mockAttributeLeadSignupFromAppUserId,
  mockCacheHandleAvailability,
  mockCaptureError,
  mockClaimPrebuiltProfileForUser,
  mockClearPendingClaimContext,
  mockCreateProfileForExistingUser,
  mockCreateUserAndProfile,
  mockDeactivateOrphanedProfiles,
  mockEnforceOnboardingRateLimit,
  mockEnsureOnboardingUserRow,
  mockEnsureEmailAvailable,
  mockEnsureHandleAvailable,
  mockExtractClientIP,
  mockFetchExistingProfile,
  mockFetchExistingUser,
  mockGetCachedAuth,
  mockGetCachedCurrentUser,
  mockHandleBackgroundAvatarUpload,
  mockHeaders,
  mockInvalidateProfileCache,
  mockInvalidateProxyUserStateCache,
  mockIsContentClean,
  mockLogOnboardingError,
  mockNormalizeUsername,
  mockProfileIsPublishable,
  mockReadPendingClaimContext,
  mockRedirect,
  mockReservePrebuiltProfileForUser,
  mockResolveClerkIdentity,
  mockFinalizePostOnboarding,
  mockMarkWaitlistSignedUpInTx,
  mockUpdateExistingProfile,
  mockValidateUsername,
  mockWithDbSessionTx,
  mockWithRetry,
  mockRevalidatePath,
  mockTrackServerEventTx,
} = vi.hoisted(() => ({
  cookieSetMock: vi.fn(),
  cookieJar: new Map<string, string>(),
  cookieDeleteMock: vi.fn(),
  mockAttributeLeadSignupFromAppUserId: vi.fn(),
  mockCacheHandleAvailability: vi.fn(),
  mockCaptureError: vi.fn(),
  mockClaimPrebuiltProfileForUser: vi.fn(),
  mockClearPendingClaimContext: vi.fn(),
  mockCreateProfileForExistingUser: vi.fn(),
  mockCreateUserAndProfile: vi.fn(),
  mockDeactivateOrphanedProfiles: vi.fn(),
  mockEnforceOnboardingRateLimit: vi.fn(),
  mockEnsureOnboardingUserRow: vi.fn(),
  mockEnsureEmailAvailable: vi.fn(),
  mockEnsureHandleAvailable: vi.fn(),
  mockExtractClientIP: vi.fn(),
  mockFetchExistingProfile: vi.fn(),
  mockFetchExistingUser: vi.fn(),
  mockGetCachedAuth: vi.fn(),
  mockGetCachedCurrentUser: vi.fn(),
  mockHandleBackgroundAvatarUpload: vi.fn(),
  mockHeaders: vi.fn(),
  mockInvalidateProfileCache: vi.fn(),
  mockInvalidateProxyUserStateCache: vi.fn(),
  mockIsContentClean: vi.fn(),
  mockLogOnboardingError: vi.fn((error: unknown) =>
    error instanceof Error ? error : new Error(String(error))
  ),
  mockNormalizeUsername: vi.fn(),
  mockProfileIsPublishable: vi.fn(),
  mockReadPendingClaimContext: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  mockReservePrebuiltProfileForUser: vi.fn(),
  mockResolveClerkIdentity: vi.fn(),
  mockFinalizePostOnboarding: vi.fn(),
  mockMarkWaitlistSignedUpInTx: vi.fn(),
  mockUpdateExistingProfile: vi.fn(),
  mockValidateUsername: vi.fn(),
  mockWithDbSessionTx: vi.fn(),
  mockWithRetry: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockTrackServerEventTx: vi.fn().mockResolvedValue({
    ok: true,
    eventId: 'server-event-1',
    deduplicated: false,
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    set: cookieSetMock,
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value === undefined ? undefined : { value };
    },
    delete: cookieDeleteMock,
  })),
  headers: mockHeaders,
}));

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
  getCachedCurrentUser: mockGetCachedCurrentUser,
}));

vi.mock('@/lib/auth/user-identity', () => ({
  resolveUserIdentity: mockResolveClerkIdentity,
}));

vi.mock('@/lib/claim/context', () => ({
  clearPendingClaimContext: mockClearPendingClaimContext,
  readPendingClaimContext: mockReadPendingClaimContext,
}));

vi.mock('@/lib/claim/finalize', () => ({
  claimPrebuiltProfileForUser: mockClaimPrebuiltProfileForUser,
  ensureOnboardingUserRow: mockEnsureOnboardingUserRow,
  reservePrebuiltProfileForUser: mockReservePrebuiltProfileForUser,
}));

vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: mockInvalidateProxyUserStateCache,
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: mockWithDbSessionTx,
}));

vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: mockInvalidateProfileCache,
}));

vi.mock('@/lib/db/client', () => ({
  withRetry: mockWithRetry,
}));

vi.mock('@/lib/env-server', () => ({
  env: { URL_ENCRYPTION_KEY: 'pending-claim-test-secret' },
  isSecureEnv: vi.fn(() => true),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/leads/funnel-events', () => ({
  attributeLeadSignupFromAppUserId: mockAttributeLeadSignupFromAppUserId,
}));

vi.mock('@/lib/onboarding/handle-availability-cache', () => ({
  cacheHandleAvailability: mockCacheHandleAvailability,
}));

vi.mock('@/lib/onboarding/rate-limit', () => ({
  enforceOnboardingRateLimit: mockEnforceOnboardingRateLimit,
}));

vi.mock('@/lib/server-analytics', () => ({
  trackServerEventTx: mockTrackServerEventTx,
  trackServerEvent: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('@/lib/utils/ip-extraction', () => ({
  extractClientIP: mockExtractClientIP,
}));

vi.mock('@/lib/validation/content-filter', () => ({
  isContentClean: mockIsContentClean,
}));

vi.mock('@/lib/validation/username', () => ({
  normalizeUsername: mockNormalizeUsername,
  validateUsername: mockValidateUsername,
}));

vi.mock('@/app/onboarding/actions/avatar', () => ({
  handleBackgroundAvatarUpload: mockHandleBackgroundAvatarUpload,
}));

vi.mock('@/app/onboarding/actions/errors', () => ({
  logOnboardingError: mockLogOnboardingError,
}));

vi.mock('@/app/onboarding/actions/helpers', () => ({
  profileIsPublishable: mockProfileIsPublishable,
}));

vi.mock('@/app/onboarding/actions/profile-setup', () => ({
  createProfileForExistingUser: mockCreateProfileForExistingUser,
  createUserAndProfile: mockCreateUserAndProfile,
  deactivateOrphanedProfiles: mockDeactivateOrphanedProfiles,
  fetchExistingProfile: mockFetchExistingProfile,
  fetchExistingUser: mockFetchExistingUser,
  updateExistingProfile: mockUpdateExistingProfile,
}));

vi.mock('@/app/onboarding/actions/post-onboarding', () => ({
  finalizePostOnboarding: mockFinalizePostOnboarding,
  runBoundedPostOnboardingSideEffect: vi.fn(
    async (
      context: string,
      operation: () => Promise<void>,
      contextData?: Record<string, string | null | undefined>
    ) => {
      try {
        await operation();
      } catch (error) {
        await mockCaptureError(`${context} failed`, error, {
          route: 'onboarding',
          contextData,
        });
      }
    }
  ),
}));

vi.mock('@/app/onboarding/actions/validation', () => ({
  ensureEmailAvailable: mockEnsureEmailAvailable,
  ensureHandleAvailable: mockEnsureHandleAvailable,
}));

vi.mock('@/lib/waitlist/signup', () => ({
  markWaitlistSignedUpInTx: mockMarkWaitlistSignedUpInTx,
}));

import { completeOnboarding } from '@/app/onboarding/actions';
import { APP_ROUTES } from '@/constants/routes';

/** The profile-setup result the mocks resolve to by default. */
function profileResult(status: 'created' | 'updated') {
  return { username: 'artist', status, profileId: 'profile-123' };
}

describe('completeOnboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieJar.clear();
    cookieSetMock.mockImplementation((name: string, value: string) =>
      cookieJar.set(name, value)
    );
    cookieDeleteMock.mockImplementation((name: string) =>
      cookieJar.delete(name)
    );
    mockClearPendingClaimContext.mockReset();

    mockGetCachedAuth.mockResolvedValue({ userId: 'clerk-user-123' });
    mockGetCachedCurrentUser.mockResolvedValue({ id: 'clerk-user-123' });
    mockValidateUsername.mockReturnValue({ isValid: true });
    mockNormalizeUsername.mockImplementation((username: string) =>
      username.trim().toLowerCase()
    );
    mockHeaders.mockResolvedValue({
      get: vi.fn((name: string) => (name === 'cookie' ? 'session=test' : null)),
    });
    mockGetCachedCurrentUser.mockResolvedValue({ id: 'clerk-user-123' });
    mockResolveClerkIdentity.mockReturnValue({
      avatarUrl: 'https://images.test/avatar.png',
      email: 'artist@example.com',
    });
    mockReadPendingClaimContext.mockResolvedValue(null);
    mockExtractClientIP.mockReturnValue('127.0.0.1');
    mockIsContentClean.mockReturnValue(true);
    mockWithRetry.mockImplementation(async (fn: () => Promise<unknown>) =>
      fn()
    );
    mockWithDbSessionTx.mockImplementation(
      async (
        callback: (tx: Record<string, unknown>, clerkUserId: string) => unknown
      ) => callback({}, 'clerk-user-123')
    );
    mockEnforceOnboardingRateLimit.mockResolvedValue(undefined);
    mockCacheHandleAvailability.mockResolvedValue(undefined);
    mockInvalidateProxyUserStateCache.mockResolvedValue(undefined);
    mockInvalidateProfileCache.mockResolvedValue(undefined);
    mockHandleBackgroundAvatarUpload.mockResolvedValue(undefined);
    mockFinalizePostOnboarding.mockResolvedValue(undefined);
    mockAttributeLeadSignupFromAppUserId.mockResolvedValue({
      leadId: null,
      userId: null,
    });
    mockEnsureEmailAvailable.mockResolvedValue(undefined);
    mockEnsureHandleAvailable.mockResolvedValue(undefined);
    mockEnsureOnboardingUserRow.mockResolvedValue({ id: 'db-user-123' });
    mockFetchExistingUser.mockResolvedValue(null);
    mockFetchExistingProfile.mockResolvedValue(null);
    mockClaimPrebuiltProfileForUser.mockResolvedValue(profileResult('updated'));
    mockCreateUserAndProfile.mockResolvedValue(profileResult('created'));
    mockCreateProfileForExistingUser.mockResolvedValue(
      profileResult('created')
    );
    mockUpdateExistingProfile.mockResolvedValue(profileResult('updated'));
    mockReservePrebuiltProfileForUser.mockResolvedValue(
      profileResult('updated')
    );
    mockDeactivateOrphanedProfiles.mockResolvedValue(undefined);
    mockProfileIsPublishable.mockReturnValue(false);
  });

  it('does not report a successful redirect as a persistence failure', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/app;307;',
    });
    mockRedirect.mockImplementationOnce(() => {
      throw redirect;
    });
    await expect(
      completeOnboarding({ username: 'artist', displayName: 'Artist' })
    ).rejects.toBe(redirect);
    expect(mockLogOnboardingError).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated users before touching persistence', async () => {
    mockGetCachedAuth.mockResolvedValueOnce({ userId: null });

    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('User not authenticated');

    expect(mockWithDbSessionTx).not.toHaveBeenCalled();
  });

  it('rejects invalid usernames', async () => {
    mockValidateUsername.mockReturnValueOnce({
      isValid: false,
      error: 'Invalid username',
    });

    await expect(
      completeOnboarding({
        username: 'artist!',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('Invalid username');
  });

  it('rejects general onboarding assignment of the reserved claim fixture', async () => {
    mockValidateUsername.mockReturnValueOnce({
      isValid: false,
      error: 'This handle is reserved and cannot be used',
    });

    await expect(
      completeOnboarding({
        username: 'e2eclaimartist',
        displayName: 'E2E Claim Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('This handle is reserved and cannot be used');

    expect(mockWithDbSessionTx).not.toHaveBeenCalled();
    expect(mockClaimPrebuiltProfileForUser).not.toHaveBeenCalled();
  });

  it('admits the claim fixture only through signed token-backed onboarding', async () => {
    mockValidateUsername.mockReturnValueOnce({
      isValid: false,
      error: 'This handle is reserved and cannot be used',
    });
    mockReadPendingClaimContext.mockResolvedValueOnce({
      mode: 'token_backed',
      creatorProfileId: 'fixture-profile',
      username: 'e2eclaimartist',
      claimTokenHash: 'verified-hash',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    mockClaimPrebuiltProfileForUser.mockResolvedValueOnce({
      username: 'e2eclaimartist',
      status: 'updated',
      profileId: 'fixture-profile',
    });

    await completeOnboarding({
      username: 'e2eclaimartist',
      displayName: 'E2E Claim Artist',
      redirectToDashboard: false,
    });

    expect(mockClaimPrebuiltProfileForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        creatorProfileId: 'fixture-profile',
        expectedUsername: 'e2eclaimartist',
        source: 'token_backed_onboarding',
        claimTokenHash: 'verified-hash',
      })
    );
    expect(mockCreateUserAndProfile).not.toHaveBeenCalled();
    expect(mockReservePrebuiltProfileForUser).not.toHaveBeenCalled();
  });

  it('does not admit the claim fixture through direct-profile onboarding', async () => {
    mockValidateUsername.mockReturnValueOnce({
      isValid: false,
      error: 'This handle is reserved and cannot be used',
    });
    mockReadPendingClaimContext.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'fixture-profile',
      username: 'e2eclaimartist',
      expectedSpotifyArtistId: 'fixture-spotify',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    await expect(
      completeOnboarding({
        username: 'e2eclaimartist',
        displayName: 'E2E Claim Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('This handle is reserved and cannot be used');

    expect(mockReservePrebuiltProfileForUser).not.toHaveBeenCalled();
    expect(mockClaimPrebuiltProfileForUser).not.toHaveBeenCalled();
  });

  it('rejects empty, oversized, and unclean display names', async () => {
    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: '   ',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('Display name is required');

    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'A'.repeat(51),
        redirectToDashboard: false,
      })
    ).rejects.toThrow('Display name must be 50 characters or less');

    mockIsContentClean.mockReturnValueOnce(false);

    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Bad Name',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('Display name contains language that is not allowed');
  });

  it('surfaces rate-limit failures through the shared onboarding error path', async () => {
    const rateLimitError = new Error('RATE_LIMITED');
    mockEnforceOnboardingRateLimit.mockRejectedValueOnce(rateLimitError);

    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('RATE_LIMITED');

    expect(mockLogOnboardingError).toHaveBeenCalledWith(rateLimitError, {
      stage: 'onboarding_persistence',
      userId: 'clerk-user-123',
    });
  });

  it('claims the exact prebuilt profile for token-backed pending claims', async () => {
    mockReadPendingClaimContext.mockResolvedValueOnce({
      mode: 'token_backed',
      creatorProfileId: 'profile-claim-123',
      username: 'artist',
      claimTokenHash: 'hash',
      leadId: 'lead-123',
      expectedSpotifyArtistId: 'spotify-123',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    await completeOnboarding({
      username: 'artist',
      displayName: 'Artist',
      redirectToDashboard: false,
    });

    expect(mockClaimPrebuiltProfileForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        creatorProfileId: 'profile-claim-123',
        displayName: 'Artist',
        expectedUsername: 'artist',
        source: 'token_backed_onboarding',
        claimTokenHash: 'hash',
      })
    );
    expect(mockReservePrebuiltProfileForUser).not.toHaveBeenCalled();
    expect(mockMarkWaitlistSignedUpInTx).toHaveBeenCalledWith(
      expect.anything(),
      'clerk-user-123'
    );
    expect(mockClearPendingClaimContext).toHaveBeenCalled();
  });

  it('keeps provider failures private and retains valid pending context for retry', async () => {
    mockReadPendingClaimContext.mockResolvedValue({
      mode: 'token_backed',
      creatorProfileId: 'profile-claim-123',
      username: 'artist',
      claimTokenHash: 'verified-hash',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    const failure = new Error(
      'private provider failure mentioning CLAIM_EXPIRED'
    );
    mockClaimPrebuiltProfileForUser.mockRejectedValueOnce(failure);
    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toBe(failure);
    expect(mockClearPendingClaimContext).not.toHaveBeenCalled();
    expect(cookieSetMock).not.toHaveBeenCalled();
  });

  it.each(['expired', 'revoked'] as const)(
    'clears a signed %s claim cookie and returns only public recovery across serialization',
    async failure => {
      const context = await vi.importActual<
        typeof import('@/lib/claim/context')
      >('@/lib/claim/context');
      const finalize = await vi.importActual<
        typeof import('@/lib/claim/finalize')
      >('@/lib/claim/finalize');
      const { mapErrorToUserMessage } = await import(
        '@/features/dashboard/organisms/onboarding-v2/shared/errors'
      );
      const profile = {
        id: 'profile-claim-123',
        usernameNormalized: 'artist',
        userId: null,
        isClaimed: false,
        claimedAt: null,
        onboardingCompletedAt: null,
        displayName: 'Artist',
        settings: null,
        claimToken: failure === 'revoked' ? null : 'verified-hash',
        claimTokenExpiresAt: new Date(
          Date.now() + (failure === 'expired' ? -60_000 : 60_000)
        ),
      };
      const tx = {
        select: () => {
          const chain = {
            from: () => chain,
            where: () => chain,
            for: () => chain,
            limit: async () => [profile],
          };
          return chain;
        },
        update: vi.fn(),
        insert: vi.fn(),
        // Per-user claim lock (lockUserProfileClaims).
        execute: async () => undefined,
      };
      mockReadPendingClaimContext.mockImplementation(
        context.readPendingClaimContext
      );
      mockClearPendingClaimContext.mockImplementation(
        context.clearPendingClaimContext
      );
      mockClaimPrebuiltProfileForUser.mockImplementation((_tx, params) =>
        finalize.claimPrebuiltProfileForUser(
          tx as unknown as Parameters<
            typeof finalize.claimPrebuiltProfileForUser
          >[0],
          params
        )
      );
      await context.writePendingClaimContext({
        mode: 'token_backed',
        creatorProfileId: profile.id,
        username: 'artist',
        claimTokenHash: 'verified-hash',
      });
      expect(await context.readPendingClaimContext()).not.toBeNull();
      cookieSetMock.mockClear();

      const result = await completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: false,
      });
      const serialized = JSON.parse(JSON.stringify(result));
      expect(serialized).toEqual({ error: 'CLAIM_EXPIRED' });
      expect(
        mapErrorToUserMessage(`[${serialized.error}]`, '/onboarding')
      ).toEqual({
        userMessage:
          'This claim link has expired or is no longer valid. Please request a new claim link.',
      });
      expect(cookieDeleteMock).toHaveBeenCalledWith(
        context.PENDING_CLAIM_COOKIE
      );
      expect(await context.readPendingClaimContext()).toBeNull();
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
      expect(mockMarkWaitlistSignedUpInTx).not.toHaveBeenCalled();
      expect(mockFinalizePostOnboarding).not.toHaveBeenCalled();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(cookieSetMock).not.toHaveBeenCalled();
    }
  );

  it('keeps signed claim context after receipt failure and clears it only on successful retry', async () => {
    const realFinalize = await vi.importActual<
      typeof import('@/lib/claim/finalize')
    >('@/lib/claim/finalize');
    const profile = {
      id: 'profile-claim-123',
      usernameNormalized: 'e2eclaimartist',
      userId: null as string | null,
      isClaimed: false,
      claimedAt: null,
      onboardingCompletedAt: null,
      displayName: 'Artist',
      settings: null,
      claimToken: 'hash',
      claimTokenExpiresAt: new Date(Date.now() + 60_000),
    };
    const tx = {
      select: (columns: Record<string, unknown>) => {
        const chain = {
          from: () => chain,
          where: () => chain,
          for: () => chain,
          limit: async () => ('claimToken' in columns ? [{ ...profile }] : []),
        };
        return chain;
      },
      update: vi.fn(() => ({
        set: (values: Record<string, unknown>) => ({
          where: () => {
            if ('isClaimed' in values) Object.assign(profile, values);
            return Object.assign(Promise.resolve(undefined), {
              returning: async () => [{ id: profile.id }],
            });
          },
        }),
      })),
      insert: vi.fn(() => ({
        values: () =>
          Object.assign(Promise.resolve(), {
            onConflictDoNothing: async () => undefined,
            onConflictDoUpdate: async () => undefined,
          }),
      })),
      // Per-user claim lock (lockUserProfileClaims).
      execute: async () => undefined,
    };
    mockClaimPrebuiltProfileForUser.mockImplementation((_tx, params) =>
      realFinalize.claimPrebuiltProfileForUser(
        tx as unknown as Parameters<
          typeof realFinalize.claimPrebuiltProfileForUser
        >[0],
        params
      )
    );
    mockFetchExistingProfile.mockImplementation(async () =>
      profile.userId ? { ...profile } : null
    );
    mockReadPendingClaimContext.mockResolvedValue({
      mode: 'token_backed',
      creatorProfileId: 'profile-claim-123',
      username: 'e2eclaimartist',
      claimTokenHash: 'hash',
      leadId: 'lead-123',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    mockAttributeLeadSignupFromAppUserId.mockRejectedValueOnce(
      new Error('receipt down')
    );
    await expect(
      completeOnboarding({
        username: 'e2eclaimartist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow('Your profile is saved');
    expect(mockClaimPrebuiltProfileForUser).toHaveBeenCalledTimes(1);
    expect(mockClearPendingClaimContext).not.toHaveBeenCalled();
    expect(cookieSetMock).not.toHaveBeenCalled();
    expect(profile.isClaimed).toBe(true);
    expect(profile.onboardingCompletedAt).toBeInstanceOf(Date);
    const writesAfterClaim = tx.update.mock.calls.length;
    const auditWritesAfterClaim = tx.insert.mock.calls.length;
    await expect(
      completeOnboarding({
        username: 'e2eclaimartist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).resolves.toMatchObject({ profileId: 'profile-claim-123' });
    expect(mockAttributeLeadSignupFromAppUserId).toHaveBeenCalledTimes(2);
    expect(mockClearPendingClaimContext).toHaveBeenCalledTimes(1);
    expect(tx.update).toHaveBeenCalledTimes(writesAfterClaim);
    expect(tx.insert).toHaveBeenCalledTimes(auditWritesAfterClaim);
    expect(cookieSetMock).toHaveBeenCalled();
  });

  it('reserves the prebuilt profile for direct pending claims', async () => {
    mockReservePrebuiltProfileForUser.mockResolvedValueOnce({
      username: 'artist',
      status: 'updated',
      profileId: 'profile-claim-456',
    });
    mockReadPendingClaimContext.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile-claim-456',
      username: 'artist',
      expectedSpotifyArtistId: 'spotify-123',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    await completeOnboarding({
      username: 'artist',
      displayName: 'Artist',
      redirectToDashboard: false,
    });

    expect(mockReservePrebuiltProfileForUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        creatorProfileId: 'profile-claim-456',
        displayName: 'Artist',
        expectedUsername: 'artist',
      })
    );
    expect(mockClaimPrebuiltProfileForUser).not.toHaveBeenCalled();
    expect(mockMarkWaitlistSignedUpInTx).not.toHaveBeenCalled();
    expect(mockClearPendingClaimContext).not.toHaveBeenCalled();
    expect(mockTrackServerEventTx).toHaveBeenCalledTimes(1);
    expect(mockTrackServerEventTx).toHaveBeenCalledWith(
      expect.anything(),
      'signup_completed',
      {
        profileId: 'profile-claim-456',
        source: 'direct_profile',
      },
      { eventIdentity: 'signup_completed:profile-claim-456' }
    );
    // Finalization stays gated for direct_profile claims...
    expect(mockFinalizePostOnboarding).not.toHaveBeenCalled();
    // ...but the completion cookie must still be set (JOV-2996) so the
    // proxy doesn't redirect the completed user back to onboarding.
    expect(cookieSetMock).toHaveBeenCalledWith(
      'jovie_onboarding_complete',
      '1',
      expect.objectContaining({
        httpOnly: true,
        maxAge: 120,
        path: '/',
        sameSite: 'lax',
      })
    );
  });

  it('creates a new user profile, caches completion, and keeps side effects non-blocking', async () => {
    mockCacheHandleAvailability.mockRejectedValueOnce(
      new Error('handle cache down')
    );

    const result = await completeOnboarding({
      username: 'Artist',
      displayName: 'Artist Name',
      email: 'artist@example.com',
      redirectToDashboard: false,
    });

    expect(result).toEqual({
      username: 'artist',
      status: 'created',
      profileId: 'profile-123',
    });
    expect(mockEnsureEmailAvailable).toHaveBeenCalledWith(
      {},
      'clerk-user-123',
      'artist@example.com'
    );
    expect(mockEnsureHandleAvailable).toHaveBeenCalledWith({}, 'artist', null);
    expect(mockCreateUserAndProfile).toHaveBeenCalledWith(
      {},
      'clerk-user-123',
      'artist@example.com',
      'artist',
      'Artist Name'
    );
    expect(mockCacheHandleAvailability).toHaveBeenCalledWith('artist', false);
    expect(mockInvalidateProxyUserStateCache).toHaveBeenCalledWith(
      'clerk-user-123'
    );
    expect(mockHandleBackgroundAvatarUpload).toHaveBeenCalledWith(
      'profile-123',
      'https://images.test/avatar.png',
      'session=test'
    );
    expect(mockFinalizePostOnboarding).toHaveBeenCalledWith(
      'clerk-user-123',
      'artist'
    );
    expect(mockCaptureError).toHaveBeenCalledWith(
      'cache_handle_availability failed',
      expect.objectContaining({
        message: 'handle cache down',
      }),
      expect.objectContaining({
        route: 'onboarding',
        contextData: { username: 'artist' },
      })
    );
    expect(cookieSetMock).toHaveBeenCalledWith(
      'jovie_onboarding_complete',
      '1',
      expect.objectContaining({
        httpOnly: true,
        maxAge: 120,
        path: '/',
        sameSite: 'lax',
      })
    );
    expect(mockInvalidateProfileCache).toHaveBeenCalledWith('artist');
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      APP_ROUTES.DASHBOARD,
      'layout'
    );
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockGetCachedCurrentUser).toHaveBeenCalled();
  });

  it('fails the completion when a durable funnel event is rejected', async () => {
    mockTrackServerEventTx.mockResolvedValueOnce({
      ok: false,
      error: 'invalid_properties',
    });

    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: false,
      })
    ).rejects.toThrow(
      'Onboarding funnel event rejected: signup_completed (invalid_properties)'
    );

    expect(mockCaptureError).toHaveBeenCalledWith(
      'onboarding funnel event rejected: signup_completed',
      expect.any(Error),
      {
        route: 'onboarding',
        event: 'signup_completed',
      }
    );
    expect(mockFinalizePostOnboarding).not.toHaveBeenCalled();
    expect(cookieSetMock).not.toHaveBeenCalled();
  });

  it('updates an existing incomplete profile and deactivates orphaned profiles', async () => {
    mockFetchExistingUser.mockResolvedValueOnce({
      id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    });
    mockUpdateExistingProfile.mockResolvedValueOnce({
      username: 'newartist',
      status: 'updated',
      profileId: 'profile-123',
    });
    mockFetchExistingProfile.mockResolvedValueOnce({
      id: 'profile-123',
      userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      username: 'old-artist',
      usernameNormalized: 'old-artist',
      displayName: 'Old Artist',
      isClaimed: false,
      isPublic: false,
      claimedAt: null,
      onboardingCompletedAt: null,
    });

    const result = await completeOnboarding({
      username: 'NewArtist',
      displayName: 'New Artist',
      redirectToDashboard: false,
    });

    expect(result).toEqual({
      username: 'newartist',
      status: 'updated',
      profileId: 'profile-123',
    });
    expect(mockEnsureHandleAvailable).toHaveBeenCalledWith(
      {},
      'newartist',
      'profile-123'
    );
    expect(mockUpdateExistingProfile).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ id: 'profile-123' }),
      'newartist',
      'New Artist',
      'NewArtist'
    );
    expect(mockDeactivateOrphanedProfiles).toHaveBeenCalledWith(
      {},
      'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      'profile-123'
    );
  });

  it('returns an already-complete profile without rewriting it', async () => {
    mockFetchExistingUser.mockResolvedValueOnce({
      id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    });
    mockFetchExistingProfile.mockResolvedValueOnce({
      id: 'profile-123',
      userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      username: 'artist',
      usernameNormalized: 'artist',
      displayName: 'Artist',
      isClaimed: true,
      isPublic: true,
      claimedAt: new Date('2024-01-01T00:00:00.000Z'),
      onboardingCompletedAt: new Date('2024-01-01T00:00:00.000Z'),
    });
    mockProfileIsPublishable.mockReturnValueOnce(true);

    const result = await completeOnboarding({
      username: 'artist',
      displayName: 'Artist',
      redirectToDashboard: false,
    });

    expect(result).toEqual({
      username: 'artist',
      status: 'complete',
      profileId: 'profile-123',
    });
    expect(mockUpdateExistingProfile).not.toHaveBeenCalled();
    expect(mockCreateProfileForExistingUser).not.toHaveBeenCalled();
  });

  it('redirects to the dashboard after a successful completion when requested', async () => {
    await expect(
      completeOnboarding({
        username: 'artist',
        displayName: 'Artist',
        redirectToDashboard: true,
      })
    ).rejects.toThrow(`REDIRECT:${APP_ROUTES.DASHBOARD}`);

    expect(cookieSetMock).toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(
      `${APP_ROUTES.DASHBOARD}?interview=1`
    );
  });
});
