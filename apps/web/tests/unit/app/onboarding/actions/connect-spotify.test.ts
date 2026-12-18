import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const selectResults: unknown[][] = [];
  const updateSetArgs: Array<Record<string, unknown>> = [];
  const syncReleasesFromSpotifyMock = vi.fn();
  const processDspArtistDiscoveryJobStandaloneMock = vi
    .fn()
    .mockResolvedValue(undefined);
  const processMusicFetchEnrichmentJobMock = vi
    .fn()
    .mockResolvedValue(undefined);
  const refreshFeaturedPlaylistFallbackCandidateMock = vi
    .fn()
    .mockResolvedValue(undefined);
  const captureErrorMock = vi.fn();
  const getArtistIdentityConfidenceMock = vi.fn().mockResolvedValue({
    profileId: 'profile_123',
    decision: 'needs_confirmation',
  });
  const requestArtistIdentityConfirmationMock = vi
    .fn()
    .mockResolvedValue('requested');
  const eqMock = vi.fn();
  const attributeLeadSignupMock = vi.fn().mockResolvedValue(undefined);
  const getCachedAuthMock = vi.fn().mockResolvedValue({ userId: 'clerk_123' });
  const trackServerEventMock = vi.fn();
  const trackServerEventTxMock = vi.fn().mockResolvedValue({
    ok: true,
    eventId: 'server-event-1',
    deduplicated: false,
  });
  const revalidatePathMock = vi.fn();
  const revalidateTagMock = vi.fn();
  const noStoreMock = vi.fn();
  const isBlacklistedSpotifyIdMock = vi.fn().mockReturnValue(false);
  const readPendingClaimContextMock = vi.fn().mockResolvedValue(null);
  const clearPendingClaimContextMock = vi.fn().mockResolvedValue(undefined);
  const claimPrebuiltProfileForUserMock = vi.fn().mockResolvedValue(undefined);
  const executeMock = vi.fn().mockResolvedValue(undefined);
  const withDbSessionTxMock = vi.fn(async callback =>
    callback({
      execute: executeMock,
      select: selectMock,
      update: updateMock,
    })
  );
  const invalidateProfileCacheMock = vi.fn().mockResolvedValue(undefined);
  const invalidateProxyUserStateCacheMock = vi
    .fn()
    .mockResolvedValue(undefined);
  const finalizePostOnboardingMock = vi.fn();
  const cookiesSetMock = vi.fn();
  const cookiesMock = vi.fn().mockResolvedValue({ set: cookiesSetMock });
  const getClaimVerificationReachMock = vi.fn().mockResolvedValue(null);
  const requestClaimVerificationMock = vi.fn().mockResolvedValue(undefined);
  const scheduleClaimVerificationCardMock = vi.fn();
  const getCurrentUserEntitlementsMock = vi
    .fn()
    .mockResolvedValue({ isPro: false, isTrialing: false });

  const selectMock = vi.fn(() => {
    const result = selectResults.shift() ?? [];
    const limitMock = vi.fn().mockResolvedValue(result);
    const whereMock = vi.fn(() => ({ limit: limitMock }));
    const fromMock = vi.fn(() => ({
      innerJoin: vi.fn(() => ({ where: whereMock })),
      where: whereMock,
    }));

    return { from: fromMock };
  });

  const updateMock = vi.fn(() => ({
    set: vi.fn((args: Record<string, unknown>) => {
      updateSetArgs.push(args);
      return {
        where: vi.fn(() => ({
          returning: vi.fn().mockResolvedValue([{ id: 'profile_123' }]),
        })),
      };
    }),
  }));

  return {
    captureErrorMock,
    getArtistIdentityConfidenceMock,
    requestArtistIdentityConfirmationMock,
    eqMock,
    attributeLeadSignupMock,
    getCachedAuthMock,
    isBlacklistedSpotifyIdMock,
    noStoreMock,
    processDspArtistDiscoveryJobStandaloneMock,
    processMusicFetchEnrichmentJobMock,
    refreshFeaturedPlaylistFallbackCandidateMock,
    readPendingClaimContextMock,
    revalidatePathMock,
    revalidateTagMock,
    selectMock,
    selectResults,
    syncReleasesFromSpotifyMock,
    trackServerEventMock,
    trackServerEventTxMock,
    clearPendingClaimContextMock,
    claimPrebuiltProfileForUserMock,
    invalidateProfileCacheMock,
    invalidateProxyUserStateCacheMock,
    finalizePostOnboardingMock,
    cookiesMock,
    cookiesSetMock,
    executeMock,
    getClaimVerificationReachMock,
    requestClaimVerificationMock,
    scheduleClaimVerificationCardMock,
    getCurrentUserEntitlementsMock,
    updateMock,
    updateSetArgs,
    withDbSessionTxMock,
  };
});

vi.mock('next/cache', () => ({
  revalidatePath: hoisted.revalidatePathMock,
  revalidateTag: hoisted.revalidateTagMock,
  unstable_noStore: hoisted.noStoreMock,
}));

vi.mock('next/headers', () => ({
  cookies: hoisted.cookiesMock,
}));

vi.mock('drizzle-orm', async importOriginal => ({
  ...(await importOriginal<typeof import('drizzle-orm')>()),
  and: vi.fn(),
  eq: hoisted.eqMock,
  ne: vi.fn(),
}));

vi.mock('@/lib/leads/funnel-events', () => ({
  attributeLeadSignupFromAppUserId: hoisted.attributeLeadSignupMock,
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: hoisted.getCachedAuthMock,
}));

vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: hoisted.invalidateProxyUserStateCacheMock,
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: hoisted.withDbSessionTxMock,
}));

vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: hoisted.invalidateProfileCacheMock,
}));

vi.mock('@/lib/claim/context', () => ({
  clearPendingClaimContext: hoisted.clearPendingClaimContextMock,
  readPendingClaimContext: hoisted.readPendingClaimContextMock,
}));

vi.mock('@/lib/claim/claim-verification.server', () => ({
  getClaimVerificationReach: hoisted.getClaimVerificationReachMock,
  requestClaimVerification: hoisted.requestClaimVerificationMock,
  scheduleClaimVerificationCard: hoisted.scheduleClaimVerificationCardMock,
}));

vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: hoisted.getCurrentUserEntitlementsMock,
}));

vi.mock('@/lib/claim/finalize', () => ({
  claimPrebuiltProfileForUser: hoisted.claimPrebuiltProfileForUserMock,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: hoisted.selectMock,
    update: hoisted.updateMock,
  },
}));

vi.mock('@/lib/db/errors', () => ({
  isUniqueViolation: vi.fn().mockReturnValue(false),
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    clerkId: 'users.clerkId',
    id: 'users.id',
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'id',
    isClaimed: 'isClaimed',
    settings: 'settings',
    spotifyId: 'spotifyId',
    spotifyUrl: 'spotifyUrl',
    updatedAt: 'updatedAt',
    userId: 'userId',
    usernameNormalized: 'usernameNormalized',
  },
  profilePhotos: {
    id: 'id',
  },
}));

vi.mock('@/lib/discography/spotify-import', () => ({
  syncReleasesFromSpotify: hoisted.syncReleasesFromSpotifyMock,
}));

vi.mock('@/lib/profile/featured-playlist-fallback', () => ({
  refreshFeaturedPlaylistFallbackCandidate:
    hoisted.refreshFeaturedPlaylistFallbackCandidateMock,
}));

vi.mock('@/lib/dsp-enrichment/jobs', () => ({
  processDspArtistDiscoveryJobStandalone:
    hoisted.processDspArtistDiscoveryJobStandaloneMock,
  processMusicFetchEnrichmentJob: hoisted.processMusicFetchEnrichmentJobMock,
}));

vi.mock('@/lib/music-resolver/artist-identity-confidence.server', () => ({
  getArtistIdentityConfidence: hoisted.getArtistIdentityConfidenceMock,
  requestArtistIdentityConfirmation:
    hoisted.requestArtistIdentityConfirmationMock,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

vi.mock('@/lib/env-server', () => ({
  env: {},
  isSecureEnv: vi.fn().mockReturnValue(false),
}));

vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: hoisted.trackServerEventMock,
  trackServerEventTx: hoisted.trackServerEventTxMock,
}));

vi.mock('@/app/onboarding/actions/post-onboarding', () => ({
  finalizePostOnboarding: hoisted.finalizePostOnboardingMock,
}));

vi.mock('@/lib/cache/tags', () => ({
  CACHE_TAGS: {
    PUBLIC_PROFILE: 'profiles-all',
    SITEMAP_CATALOG: 'sitemap-catalog',
  },
  createPublicReleasesTag: vi.fn().mockReturnValue('public-releases-tag'),
  createReleasesTag: vi.fn().mockReturnValue('releases-tag'),
  createSmartLinkContentTag: vi.fn().mockReturnValue('smart-link-tag'),
}));

vi.mock('@/lib/spotify/blacklist', () => ({
  isBlacklistedSpotifyId: hoisted.isBlacklistedSpotifyIdMock,
}));

function queueOwnedProfile(
  settings: Record<string, unknown> = {},
  overrides: { readonly isAdmin?: boolean } = {}
) {
  hoisted.selectResults.push([
    {
      dbUserId: 'db_user_123',
      handle: 'artist',
      id: 'profile_123',
      isAdmin: overrides.isAdmin ?? false,
      isClaimed: false,
      settings,
      spotifyId: null,
    },
  ]);
}

function queueNoExistingClaim() {
  // One preflight read and one transaction-locked recheck.
  hoisted.selectResults.push([], []);
}

function queueLatestSettings(settings: Record<string, unknown> = {}) {
  hoisted.selectResults.push([{ settings }]);
}

describe('connectOnboardingSpotifyArtist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.attributeLeadSignupMock.mockResolvedValue(undefined);
    hoisted.selectResults.length = 0;
    hoisted.updateSetArgs.length = 0;
    hoisted.getCachedAuthMock.mockResolvedValue({ userId: 'clerk_123' });
    hoisted.isBlacklistedSpotifyIdMock.mockReturnValue(false);
    hoisted.readPendingClaimContextMock.mockResolvedValue(null);
    hoisted.getClaimVerificationReachMock.mockResolvedValue(null);
    hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
      isPro: false,
      isTrialing: false,
    });
  });

  it('holds a high-reach artist for verification instead of linking it', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([]); // no other exact-ID profile
    hoisted.getClaimVerificationReachMock.mockResolvedValue(2_400_000);
    hoisted.cookiesMock.mockResolvedValueOnce({
      get: vi.fn().mockReturnValue({ value: 'journey-1' }),
      set: hoisted.cookiesSetMock,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Famous Artist',
      profileId: 'profile_123',
      spotifyArtistId: 'famous_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/famous_spotify_id',
    });

    expect(result).toMatchObject({
      success: false,
      verificationPending: true,
      importing: false,
      imported: 0,
    });
    expect(result.message).toContain('Verification in progress');
    expect(hoisted.requestClaimVerificationMock).toHaveBeenCalledWith({
      profileId: 'profile_123',
      spotifyArtistId: 'famous_spotify_id',
      artistName: 'Famous Artist',
      reach: 2_400_000,
      paid: false,
      acquisitionId: 'journey-1',
    });
    // Nothing attributes the artist: no identity write, claim or import.
    expect(hoisted.updateSetArgs).toHaveLength(0);
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('queues a paying subscriber straight to pending verification', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([]);
    hoisted.getClaimVerificationReachMock.mockResolvedValue(80_000);
    hoisted.getCurrentUserEntitlementsMock.mockResolvedValue({
      isPro: true,
      isTrialing: false,
    });
    hoisted.cookiesMock.mockResolvedValueOnce({
      get: vi.fn().mockReturnValue(undefined),
      set: hoisted.cookiesSetMock,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    await connectOnboardingSpotifyArtist({
      artistName: 'Rising Artist',
      profileId: 'profile_123',
      spotifyArtistId: 'rising_spotify_id',
      spotifyArtistUrl: '',
    });

    expect(hoisted.requestClaimVerificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ paid: true, acquisitionId: undefined })
    );
  });

  it('keeps the already-claimed answer for a claimed high-reach artist', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([
      { id: 'other_profile', isClaimed: true, settings: {} },
    ]);
    hoisted.getClaimVerificationReachMock.mockResolvedValue(2_400_000);

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Famous Artist',
      profileId: 'profile_123',
      spotifyArtistId: 'famous_spotify_id',
      spotifyArtistUrl: '',
    });

    expect(result.success).toBe(false);
    expect(result.verificationPending).toBeUndefined();
    expect(hoisted.getClaimVerificationReachMock).not.toHaveBeenCalled();
    expect(hoisted.requestClaimVerificationMock).not.toHaveBeenCalled();
  });

  it('waits for inline import and enrichment before succeeding', async () => {
    hoisted.getCachedAuthMock.mockResolvedValueOnce({
      userId: 'app-user-uuid',
    });
    queueOwnedProfile({ existing: 'value' });
    queueNoExistingClaim();
    queueLatestSettings({ spotifyImportStatus: 'importing' });

    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      imported: 3,
      releases: [{ id: 'release_1' }],
      success: true,
      total: 3,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toMatchObject({
      artistName: 'Artist Name',
      imported: 3,
      importing: false,
      success: true,
    });
    expect(hoisted.eqMock).toHaveBeenCalledWith('users.id', 'app-user-uuid');
    expect(hoisted.eqMock).not.toHaveBeenCalledWith(
      'users.clerkId',
      expect.anything()
    );
    expect(hoisted.syncReleasesFromSpotifyMock).toHaveBeenCalledWith(
      'profile_123',
      { includeTracks: true }
    );
    expect(
      hoisted.processDspArtistDiscoveryJobStandaloneMock
    ).toHaveBeenCalledOnce();
    expect(hoisted.processMusicFetchEnrichmentJobMock).toHaveBeenCalledOnce();
    // Right-artist gate runs after discovery and asks the owner to confirm.
    expect(hoisted.getArtistIdentityConfidenceMock).toHaveBeenCalledWith(
      'profile_123'
    );
    expect(hoisted.requestArtistIdentityConfirmationMock).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'needs_confirmation' })
    );
    expect(
      hoisted.refreshFeaturedPlaylistFallbackCandidateMock
    ).toHaveBeenCalledWith({
      artistName: 'Artist Name',
      artistSpotifyId: 'artist_spotify_id',
      profileId: 'profile_123',
      usernameNormalized: 'artist',
    });
    expect(hoisted.updateSetArgs[1]).toMatchObject({
      settings: expect.objectContaining({
        spotifyArtistName: 'Artist Name',
        spotifyImportStatus: 'complete',
        spotifyImportTotal: 3,
      }),
    });
  });

  describe('self-serve claims stay private until ownership is proven', () => {
    const importOk = {
      imported: 2,
      releases: [{ id: 'release_1' }],
      success: true,
      total: 2,
    };

    async function connect() {
      const { connectOnboardingSpotifyArtist } = await import(
        '@/app/onboarding/actions/connect-spotify'
      );
      return connectOnboardingSpotifyArtist({
        artistName: 'Small Artist',
        profileId: 'profile_123',
        spotifyArtistId: 'small_spotify_id',
        spotifyArtistUrl: 'https://open.spotify.com/artist/small_spotify_id',
      });
    }

    it('stores a proof-only request with a proof code in the attach write', async () => {
      queueOwnedProfile({ existing: 'value' });
      queueNoExistingClaim();
      queueLatestSettings({ spotifyImportStatus: 'importing' });
      hoisted.syncReleasesFromSpotifyMock.mockResolvedValue(importOk);

      const result = await connect();

      expect(result).toMatchObject({ success: true, proofPending: true });
      // The identity is attached and the catalog still imports.
      expect(hoisted.syncReleasesFromSpotifyMock).toHaveBeenCalledWith(
        'profile_123',
        { includeTracks: true }
      );
      const attach = hoisted.updateSetArgs[0];
      expect(attach).toMatchObject({ spotifyId: 'small_spotify_id' });
      expect(attach).not.toHaveProperty('isPublic');
      const record = (attach.settings as Record<string, unknown>)
        .claimVerification as Record<string, unknown>;
      expect(record).toMatchObject({
        status: 'pending_verification',
        proofOnly: true,
        spotifyArtistId: 'small_spotify_id',
        paidAt: null,
      });
      expect(record.proofCode).toMatch(/^jovie-verify-[a-z2-9]{10}$/);
      expect((attach.settings as Record<string, unknown>).existing).toBe(
        'value'
      );
      expect(hoisted.trackServerEventTxMock).toHaveBeenCalledWith(
        expect.anything(),
        'claim_private_created',
        {
          profileId: 'profile_123',
          source: 'onboarding_spotify_connect',
          requestedAtMs: Date.parse(record.requestedAt as string),
        },
        expect.objectContaining({
          eventIdentity: expect.stringMatching(
            /^claim_private_created:profile_123:\d+$/
          ),
        })
      );
      expect(hoisted.scheduleClaimVerificationCardMock).toHaveBeenCalledWith({
        profileId: 'profile_123',
        handle: 'artist',
        record,
      });
    });

    it('does not publish a direct prebuilt-profile claim on the ID match', async () => {
      queueOwnedProfile();
      queueNoExistingClaim();
      queueLatestSettings({ spotifyImportStatus: 'importing' });
      hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
        mode: 'direct_profile',
        creatorProfileId: 'profile_123',
        username: 'artist',
        expectedSpotifyArtistId: 'small_spotify_id',
        issuedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      });
      hoisted.syncReleasesFromSpotifyMock.mockResolvedValue(importOk);

      const result = await connect();

      expect(result).toMatchObject({ proofPending: true });
      expect(hoisted.claimPrebuiltProfileForUserMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          source: 'direct_profile_spotify_match',
          publish: false,
        })
      );
      expect(
        (hoisted.updateSetArgs[0].settings as Record<string, unknown>)
          .claimVerification
      ).toMatchObject({ proofOnly: true, status: 'pending_verification' });
      expect(hoisted.trackServerEventTxMock).toHaveBeenCalledWith(
        expect.anything(),
        'claim_private_created',
        expect.objectContaining({ source: 'direct_profile_spotify_match' }),
        expect.anything()
      );
    });

    it('does not re-gate a re-connect of the identity already linked', async () => {
      hoisted.selectResults.push([
        {
          dbUserId: 'db_user_123',
          handle: 'artist',
          id: 'profile_123',
          isAdmin: false,
          isClaimed: true,
          settings: {},
          spotifyId: 'small_spotify_id',
        },
      ]);
      queueNoExistingClaim();
      queueLatestSettings({ spotifyImportStatus: 'importing' });
      hoisted.syncReleasesFromSpotifyMock.mockResolvedValue(importOk);

      const result = await connect();

      expect(result).not.toHaveProperty('proofPending');
      expect(hoisted.updateSetArgs[0].settings).not.toHaveProperty(
        'claimVerification'
      );
      expect(hoisted.scheduleClaimVerificationCardMock).not.toHaveBeenCalled();
    });

    it('exempts an admin actor', async () => {
      queueOwnedProfile({}, { isAdmin: true });
      queueNoExistingClaim();
      queueLatestSettings({ spotifyImportStatus: 'importing' });
      hoisted.syncReleasesFromSpotifyMock.mockResolvedValue(importOk);

      const result = await connect();

      expect(result).not.toHaveProperty('proofPending');
      expect(hoisted.updateSetArgs[0].settings).not.toHaveProperty(
        'claimVerification'
      );
      expect(hoisted.trackServerEventTxMock).not.toHaveBeenCalledWith(
        expect.anything(),
        'claim_private_created',
        expect.anything(),
        expect.anything()
      );
    });
  });

  it('rejects a profile outside the app user ownership scope', async () => {
    hoisted.getCachedAuthMock.mockResolvedValueOnce({
      userId: 'other-app-user-uuid',
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    await expect(
      connectOnboardingSpotifyArtist({
        artistName: 'Artist Name',
        profileId: 'profile_123',
        spotifyArtistId: 'artist_spotify_id',
        spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
      })
    ).rejects.toThrow('Profile not found');
    expect(hoisted.eqMock).toHaveBeenCalledWith(
      'users.id',
      'other-app-user-uuid'
    );
    expect(hoisted.eqMock).not.toHaveBeenCalledWith(
      'users.clerkId',
      expect.anything()
    );
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('fails closed when Spotify import completes without releases', async () => {
    queueOwnedProfile();
    queueNoExistingClaim();
    queueLatestSettings({ spotifyImportStatus: 'importing' });

    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      imported: 0,
      releases: [],
      success: false,
      total: 0,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toMatchObject({
      imported: 0,
      importing: false,
      message: 'Spotify import finished with errors.',
      success: false,
    });
    expect(
      hoisted.processDspArtistDiscoveryJobStandaloneMock
    ).not.toHaveBeenCalled();
    expect(hoisted.processMusicFetchEnrichmentJobMock).not.toHaveBeenCalled();
    expect(hoisted.updateSetArgs[1]).toMatchObject({
      settings: expect.objectContaining({
        spotifyImportStatus: 'failed',
        spotifyImportTotal: 0,
      }),
    });
  });

  it('marks the profile failed when Spotify import throws', async () => {
    queueOwnedProfile({ existing: 'value' });
    queueNoExistingClaim();

    hoisted.syncReleasesFromSpotifyMock.mockRejectedValue(new Error('boom'));

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toMatchObject({
      imported: 0,
      importing: false,
      message: 'Spotify import failed.',
      success: false,
    });
    const patch = new PgDialect().sqlToQuery(
      hoisted.updateSetArgs[1].settings as SQL
    );
    expect(patch.sql).toMatch(/COALESCE\(.+\) \|\| .+::jsonb/);
    expect(patch.params).toEqual([
      'settings',
      JSON.stringify({ spotifyImportStatus: 'failed' }),
    ]);
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Spotify import failed during onboarding connect',
      expect.any(Error),
      expect.objectContaining({
        action: 'connectOnboardingSpotifyArtist',
        creatorProfileId: 'profile_123',
      })
    );
  });

  it('finalizes post-onboarding work after direct-profile claim finalization', async () => {
    queueOwnedProfile();
    queueNoExistingClaim();
    queueLatestSettings({ spotifyImportStatus: 'importing' });
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'artist_spotify_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      imported: 1,
      releases: [{ id: 'release_1' }],
      success: true,
      total: 1,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(hoisted.claimPrebuiltProfileForUserMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        creatorProfileId: 'profile_123',
        expectedUsername: 'artist',
        source: 'direct_profile_spotify_match',
      })
    );
    expect(hoisted.attributeLeadSignupMock).toHaveBeenCalledWith('clerk_123');
    expect(
      hoisted.attributeLeadSignupMock.mock.invocationCallOrder[0]
    ).toBeLessThan(hoisted.cookiesSetMock.mock.invocationCallOrder[0]);
    expect(hoisted.clearPendingClaimContextMock).toHaveBeenCalled();
    expect(hoisted.cookiesSetMock).toHaveBeenCalledWith(
      'jovie_onboarding_complete',
      '1',
      expect.objectContaining({
        httpOnly: true,
        maxAge: 120,
        path: '/',
      })
    );
    expect(hoisted.finalizePostOnboardingMock).toHaveBeenCalledWith(
      'clerk_123',
      'artist'
    );
  });

  it('fails the direct claim transaction when a durable funnel event is rejected', async () => {
    queueOwnedProfile();
    queueNoExistingClaim();
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'artist_spotify_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    hoisted.trackServerEventTxMock.mockResolvedValueOnce({
      ok: false,
      error: 'invalid_properties',
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    await expect(
      connectOnboardingSpotifyArtist({
        artistName: 'Artist Name',
        profileId: 'profile_123',
        spotifyArtistId: 'artist_spotify_id',
        spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
      })
    ).rejects.toThrow(
      'Onboarding Spotify funnel event rejected: claim_completed (invalid_properties)'
    );

    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'onboarding Spotify funnel event rejected',
      expect.any(Error),
      {
        action: 'connectOnboardingSpotifyArtist',
        event: 'claim_completed',
      }
    );
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.attributeLeadSignupMock).not.toHaveBeenCalled();
    expect(hoisted.cookiesSetMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('does not report direct claim success when activation receipt persistence fails', async () => {
    queueOwnedProfile();
    queueNoExistingClaim();
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'artist_spotify_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    hoisted.attributeLeadSignupMock.mockRejectedValueOnce(
      new Error('receipt unavailable')
    );
    await expect(
      connectOnboardingSpotifyArtist({
        artistName: 'Artist Name',
        profileId: 'profile_123',
        spotifyArtistId: 'artist_spotify_id',
        spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
      })
    ).rejects.toThrow('Your profile is saved. Please retry to confirm setup.');
    expect(hoisted.claimPrebuiltProfileForUserMock).toHaveBeenCalled();
    expect(hoisted.cookiesSetMock).not.toHaveBeenCalled();
    expect(hoisted.clearPendingClaimContextMock).not.toHaveBeenCalled();
    expect(hoisted.finalizePostOnboardingMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('reconciles a receipt retry after the direct profile was already committed', async () => {
    hoisted.selectResults.push([
      {
        dbUserId: 'db_user_123',
        handle: 'artist',
        id: 'profile_123',
        isClaimed: true,
        settings: {},
        spotifyId: 'artist_spotify_id',
      },
    ]);
    queueNoExistingClaim();
    queueLatestSettings({ spotifyImportStatus: 'importing' });
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'artist_spotify_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      imported: 1,
      releases: [{ id: 'release_1' }],
      success: true,
      total: 1,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.attributeLeadSignupMock).toHaveBeenCalledWith('clerk_123');
    expect(
      hoisted.attributeLeadSignupMock.mock.invocationCallOrder[0]
    ).toBeLessThan(hoisted.cookiesSetMock.mock.invocationCallOrder[0]);
    expect(hoisted.clearPendingClaimContextMock).toHaveBeenCalled();
    expect(hoisted.cookiesSetMock).toHaveBeenCalledWith(
      'jovie_onboarding_complete',
      '1',
      expect.objectContaining({
        httpOnly: true,
        maxAge: 120,
        path: '/',
      })
    );
    expect(hoisted.finalizePostOnboardingMock).toHaveBeenCalledWith(
      'clerk_123',
      'artist'
    );
  });

  it('rejects when the Spotify artist is already claimed by a different profile', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([{ id: 'other_profile_456' }]); // existingClaim found

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toEqual({
      success: false,
      importing: false,
      message:
        'This Spotify artist is already linked to another Jovie account. Please sign in with the original account or choose a different artist.',
      imported: 0,
      artistName: 'Artist Name',
    });
    // The claim was rejected before any write or import work started.
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
  });

  it('rejects an exact-ID structured-credit profile without profile-specific proof', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([
      {
        id: 'credit_profile_456',
        isClaimed: false,
        settings: {
          unclaimedArtistProfile: {
            state: 'unclaimed',
            source: 'structured_spotify_release_credit',
            artistRegistryId: 'f5441adb-6789-449a-9553-ab7460c9c61c',
            provider: 'spotify',
            providerArtistId: 'artist_spotify_id',
            ownershipVerified: false,
            representationVerified: false,
            consentObtained: false,
          },
        },
      },
    ]);

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toEqual({
      success: false,
      importing: false,
      message:
        'This artist already has an unclaimed Jovie profile and requires verified ownership before it can be claimed.',
      imported: 0,
      artistName: 'Artist Name',
    });
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('fails closed when duplicate exact-ID profiles already exist', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push([
      {
        id: 'claimed_profile',
        isClaimed: true,
        settings: {},
      },
      {
        id: 'unclaimed_profile',
        isClaimed: false,
        settings: {
          unclaimedArtistProfile: {
            state: 'unclaimed',
            source: 'structured_spotify_release_credit',
            artistRegistryId: 'f5441adb-6789-449a-9553-ab7460c9c61c',
            provider: 'spotify',
            providerArtistId: 'artist_spotify_id',
            ownershipVerified: false,
            representationVerified: false,
            consentObtained: false,
          },
        },
      },
    ]);

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result.success).toBe(false);
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('fails closed when an exact-ID profile wins after the preflight read', async () => {
    queueOwnedProfile();
    hoisted.selectResults.push(
      [],
      [{ id: 'concurrent_winner', isClaimed: false, settings: {} }]
    );

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result.success).toBe(false);
    expect(hoisted.executeMock).toHaveBeenCalledOnce();
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('rejects a direct-profile claim awaiting match when no expectedSpotifyArtistId is set yet', async () => {
    queueOwnedProfile();
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: null,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toEqual({
      success: false,
      importing: false,
      message: 'This profile needs a claim link before it can be claimed.',
      imported: 0,
      artistName: 'Artist Name',
    });
    // Guard fires before the existingClaim lookup, any write, or the claim
    // finalization/import path.
    expect(hoisted.selectMock).toHaveBeenCalledTimes(1);
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('allows an exact-ID verified claim for an automatic unclaimed profile', async () => {
    queueOwnedProfile({
      unclaimedArtistProfile: {
        state: 'unclaimed',
        source: 'structured_spotify_release_credit',
        artistRegistryId: 'f5441adb-6789-449a-9553-ab7460c9c61c',
        provider: 'spotify',
        providerArtistId: 'artist_spotify_id',
        ownershipVerified: false,
        representationVerified: false,
        consentObtained: false,
      },
    });
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'artist_spotify_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
    queueNoExistingClaim();
    queueLatestSettings({
      unclaimedArtistProfile: {
        state: 'claimed',
        source: 'structured_spotify_release_credit',
        artistRegistryId: 'f5441adb-6789-449a-9553-ab7460c9c61c',
        provider: 'spotify',
        providerArtistId: 'artist_spotify_id',
        ownershipVerified: true,
        representationVerified: false,
        consentObtained: true,
      },
    });
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      imported: 0,
      releases: [],
      success: true,
      total: 0,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );
    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toMatchObject({
      success: true,
      importing: false,
    });
    expect(hoisted.withDbSessionTxMock).toHaveBeenCalledOnce();
    expect(hoisted.claimPrebuiltProfileForUserMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        source: 'direct_profile_spotify_match',
        creatorProfileId: 'profile_123',
      })
    );
    expect(hoisted.syncReleasesFromSpotifyMock).toHaveBeenCalledOnce();
  });

  it('rejects a direct-profile claim when the selected Spotify artist does not match the expected one', async () => {
    queueOwnedProfile();
    hoisted.readPendingClaimContextMock.mockResolvedValueOnce({
      mode: 'direct_profile',
      creatorProfileId: 'profile_123',
      username: 'artist',
      expectedSpotifyArtistId: 'different_artist_id',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });

    const { connectOnboardingSpotifyArtist } = await import(
      '@/app/onboarding/actions/connect-spotify'
    );

    const result = await connectOnboardingSpotifyArtist({
      artistName: 'Artist Name',
      profileId: 'profile_123',
      spotifyArtistId: 'artist_spotify_id',
      spotifyArtistUrl: 'https://open.spotify.com/artist/artist_spotify_id',
    });

    expect(result).toEqual({
      success: false,
      importing: false,
      message:
        'Please choose the Spotify artist already attached to this profile.',
      imported: 0,
      artistName: 'Artist Name',
    });
    // Mismatch guard fires before the existingClaim lookup, any write, or
    // the claim finalization/import path — a regression that dropped or
    // inverted this check would otherwise let the wrong artist claim through.
    expect(hoisted.selectMock).toHaveBeenCalledTimes(1);
    expect(hoisted.updateMock).not.toHaveBeenCalled();
    expect(hoisted.withDbSessionTxMock).not.toHaveBeenCalled();
    expect(hoisted.claimPrebuiltProfileForUserMock).not.toHaveBeenCalled();
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });
});
