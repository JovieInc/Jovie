import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));

import {
  advanceOnboardingProfileDraft,
  emptyOnboardingProfileDraft,
} from '@/lib/onboarding/profile-draft';
import { waitlistDecisionMessageRows } from '../../api/onboarding/claim-message-rows';
import { approvedArtist } from './approved-artist.fixture';

const spotify = vi.hoisted(() => ({ searchArtists: vi.fn(), queue: vi.fn() }));
vi.mock('@/lib/spotify', () => ({ spotifyClient: spotify }));
vi.mock('@/lib/claim/reach-recheck-queue.server', () => ({
  queueClaimReachRecheck: spotify.queue,
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'user_1' }),
}));
vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: async () => 'session',
  clearOnboardingSessionCookie: vi.fn(),
}));
vi.mock('@/lib/analytics/signup-replay.server', () => ({
  linkOnboardingSessionReplaysToUser: async () => undefined,
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => false,
}));
vi.mock('@/lib/onboarding/claim-waitlist-receipt', () => ({
  createWaitlistReceiptOrThrow: vi.fn(),
  hasWaitlistIntakeIdentity: vi.fn(),
  WaitlistIntakeRequiredError: class extends Error {},
  WaitlistPersistenceError: class extends Error {},
}));
vi.mock('@/lib/onboarding/finished-interview.server', () => ({
  findUnfinishedOnboardingConversation: async () => null,
}));
vi.mock('@/app/onboarding/actions/activate-trial', () => ({
  activateTrial: vi.fn(),
}));

const mockRevenueFailure = vi.hoisted(() => vi.fn());
const claimVerification = vi.hoisted(() => ({
  getReach: vi.fn().mockResolvedValue(null),
  lookup: vi.fn(async () => ({ followers: 50000, name: null })),
  request: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  getClaimVerificationReach: claimVerification.getReach,
  lookupArtistReach: claimVerification.lookup,
  requestClaimVerification: claimVerification.request,
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mockRevenueFailure,
}));

const {
  mockDbSelect,
  mockIdentityConflict,
  mockDbUpdate,
  mockDbInsert,
  mockRecordFunnelStep,
  mockFetchArtistBySpotifyUrl,
  mockReserveOnboardingHandle,
  mockDeriveClaimedOnboardingStateFromMessageRows,
} = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockIdentityConflict: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockDbInsert: vi.fn(),
  mockRecordFunnelStep: vi.fn().mockResolvedValue(undefined),
  mockFetchArtistBySpotifyUrl: vi.fn(),
  mockReserveOnboardingHandle: vi.fn(),
  mockDeriveClaimedOnboardingStateFromMessageRows: vi.fn(),
}));

const mockRecordArtistOfferStage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mockRecordArtistOfferStage,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'jv_acquisition_id'
        ? { value: '9b0c2f4e-1d2a-4c3b-8e5f-0a1b2c3d4e5f' }
        : undefined,
  }),
}));

vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: mockRecordFunnelStep,
}));

vi.mock('@/lib/auth/session', () => ({
  getDbUser: async () => ({ id: 'user_1', userStatus: 'waitlist_approved' }),
  withDbSessionTx: async (callback: (tx: unknown) => Promise<unknown>) =>
    callback({
      execute: vi.fn().mockResolvedValue(undefined),
      select: (fields: unknown) => {
        if (fields)
          return {
            from: () => ({
              where: () => ({ limit: async () => [{ id: 'user_1' }] }),
            }),
          };
        return mockDbSelect();
      },
      update: mockDbUpdate,
      insert: mockDbInsert,
    }),
}));
vi.mock('@/lib/profile/spotify-profile-identity', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/profile/spotify-profile-identity')
  >()),
  assertSpotifyProfileIdentityAvailable: mockIdentityConflict,
  lockSpotifyProfileIdentity: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
    update: mockDbUpdate,
    insert: mockDbInsert,
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    id: 'users.id',
    email: 'users.email',
    activeProfileId: 'users.active_profile_id',
    updatedAt: 'users.updated_at',
  },
}));

vi.mock('@/lib/db/schema/chat', () => ({
  chatMessages: {
    toolCalls: 'chat_messages.tool_calls',
    conversationId: 'chat_messages.conversation_id',
    createdAt: 'chat_messages.created_at',
  },
  chatConversations: {
    id: 'chat_conversations.id',
    userId: 'chat_conversations.user_id',
    creatorProfileId: 'chat_conversations.creator_profile_id',
    updatedAt: 'chat_conversations.updated_at',
  },
  chatAuditLog: {
    userId: 'chat_audit_log.user_id',
    creatorProfileId: 'chat_audit_log.creator_profile_id',
    conversationId: 'chat_audit_log.conversation_id',
    action: 'chat_audit_log.action',
    field: 'chat_audit_log.field',
    previousValue: 'chat_audit_log.previous_value',
    newValue: 'chat_audit_log.new_value',
    metadata: 'chat_audit_log.metadata',
    ipAddress: 'chat_audit_log.ip_address',
    userAgent: 'chat_audit_log.user_agent',
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    bio: 'creator_profiles.bio',
    id: 'creator_profiles.id',
    userId: 'creator_profiles.user_id',
    username: 'creator_profiles.username',
    usernameNormalized: 'creator_profiles.username_normalized',
    displayName: 'creator_profiles.display_name',
    displayNameLocked: 'creator_profiles.display_name_locked',
    isClaimed: 'creator_profiles.is_claimed',
    isPublic: 'creator_profiles.is_public',
    claimedAt: 'creator_profiles.claimed_at',
    onboardingCompletedAt: 'creator_profiles.onboarding_completed_at',
    settings: 'creator_profiles.settings',
    updatedAt: 'creator_profiles.updated_at',
    avatarLockedByUser: 'creator_profiles.avatar_locked_by_user',
    avatarUrl: 'creator_profiles.avatar_url',
    creatorType: 'creator_profiles.creator_type',
    genres: 'creator_profiles.genres',
    spotifyFollowers: 'creator_profiles.spotify_followers',
    spotifyId: 'creator_profiles.spotify_id',
    spotifyPopularity: 'creator_profiles.spotify_popularity',
    spotifyUrl: 'creator_profiles.spotify_url',
    theme: 'creator_profiles.theme',
    ingestionStatus: 'creator_profiles.ingestion_status',
  },
  userProfileClaims: {
    userId: 'user_profile_claims.user_id',
    creatorProfileId: 'user_profile_claims.creator_profile_id',
    role: 'user_profile_claims.role',
  },
}));

vi.mock('drizzle-orm', () => ({
  isNull: vi.fn(),
  inArray: vi.fn(),
  sql: vi.fn(),
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  desc: vi.fn((col: unknown) => ({ desc: col })),
  eq: vi.fn((col: unknown, val: unknown) => ({ eq: [col, val] })),
}));

vi.mock('@/lib/dsp-enrichment/providers/musicfetch', () => ({
  fetchArtistBySpotifyUrl: mockFetchArtistBySpotifyUrl,
}));

vi.mock('@/lib/onboarding/claimed-state', () => ({
  deriveClaimedOnboardingStateFromMessageRows:
    mockDeriveClaimedOnboardingStateFromMessageRows,
}));

vi.mock('@/lib/onboarding/reserved-handle', () => ({
  reserveOnboardingHandle: mockReserveOnboardingHandle,
}));

const mockScheduleCatalogImport = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/lib/onboarding/catalog-import.server', () => ({
  savePrivateCatalog: vi.fn(),
  scheduleOnboardingCatalogImport: mockScheduleCatalogImport,
}));

vi.mock('@/lib/tasks/chat-work-record', () => ({
  ensureChatWorkRecord: vi.fn().mockResolvedValue(null),
}));

import * as tracking from '@/lib/error-tracking';
import { materializeClaimedOnboardingProfile } from '@/lib/onboarding/claim-profile';

const HANDLE_UNIQUE_VIOLATION = new Error(
  'duplicate key value violates unique constraint "creator_profiles_username_normalized_unique"'
);

function setupConversationSelect(
  conversation: { id: string; userId: string | null } | null
) {
  const limit = vi.fn().mockResolvedValue(conversation ? [conversation] : []);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

function setupMessageSelect() {
  const orderBy = vi.fn().mockResolvedValue([{ toolCalls: [] }]);
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

function setupOwnedConversationAndMessages(userId = 'user_1') {
  setupConversationSelect({ id: 'conv_1', userId });
  setupMessageSelect();
}

function setupExistingProfileSelect(profile: Record<string, unknown> | null) {
  const limit = vi.fn().mockReturnValue({
    for: vi.fn().mockResolvedValue(profile ? [profile] : []),
  });
  const orderBy = vi.fn().mockReturnValue({ limit });
  const where = vi.fn().mockReturnValue({ orderBy });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValue({ from });
}

function queueProfileInsert(
  outcome:
    | { id: string }
    | { error: Error }
    | Array<{ id: string } | { error: Error }>
): ReturnType<typeof vi.fn>[] {
  const outcomes = Array.isArray(outcome) ? outcome : [outcome];
  const valueSpies: ReturnType<typeof vi.fn>[] = [];

  for (const current of outcomes) {
    const returning =
      'error' in current
        ? vi.fn().mockRejectedValue(current.error)
        : vi.fn().mockResolvedValue([current]);
    const values = vi.fn().mockReturnValue({ returning });
    valueSpies.push(values);
    mockDbInsert.mockReturnValueOnce({ values });
  }

  return valueSpies;
}

function queueProfileUpdate(
  outcome:
    | { id: string }
    | { error: Error }
    | Array<{ id: string } | { error: Error }>
): ReturnType<typeof vi.fn>[] {
  const outcomes = Array.isArray(outcome) ? outcome : [outcome];
  const valueSpies: ReturnType<typeof vi.fn>[] = [];

  for (const current of outcomes) {
    const returning =
      'error' in current
        ? vi.fn().mockRejectedValue(current.error)
        : vi.fn().mockResolvedValue([current]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    valueSpies.push(set);
    mockDbUpdate.mockReturnValueOnce({ set });
  }

  return valueSpies;
}

function queuePostPersistWrites(
  owner: { email: string | null } | null = { email: 'artist@band.com' }
) {
  const userReturning = vi.fn().mockResolvedValue(owner ? [owner] : []);
  const userWhere = vi.fn().mockReturnValue({ returning: userReturning });
  const userSet = vi.fn().mockReturnValue({ where: userWhere });
  mockDbUpdate.mockReturnValueOnce({ set: userSet });

  const claimValues = vi.fn().mockReturnValue({ onConflictDoNothing: vi.fn() });
  mockDbInsert.mockReturnValueOnce({ values: claimValues });

  const conversationWhere = vi.fn().mockResolvedValue(undefined);
  const conversationSet = vi.fn().mockReturnValue({ where: conversationWhere });
  mockDbUpdate.mockReturnValueOnce({ set: conversationSet });

  const auditValues = vi.fn().mockResolvedValue(undefined);
  mockDbInsert.mockReturnValueOnce({ values: auditValues });

  return { userWhere, userReturning, claimValues, userSet };
}

// Reserved mode skips the users.activeProfileId update and the
// userProfileClaims row — only the conversation link and audit write remain.
function queueReservedPostPersistWrites() {
  const conversationWhere = vi.fn().mockResolvedValue(undefined);
  const conversationSet = vi.fn().mockReturnValue({ where: conversationWhere });
  mockDbUpdate.mockReturnValueOnce({ set: conversationSet });

  const auditValues = vi.fn().mockResolvedValue(undefined);
  mockDbInsert.mockReturnValueOnce({ values: auditValues });
}

const claimInput = {
  userId: 'user_1',
  conversationId: 'conv_1',
  ipAddress: '127.0.0.1',
  userAgent: 'vitest',
} as const;

const publicClaimInput = {
  ...claimInput,
  ipAddress: null,
  userAgent: null,
  visibility: 'public',
} as const;

describe('materializeClaimedOnboardingProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIdentityConflict.mockReset();
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: null,
      handle: 'coolartist',
      socialLinks: [],
      interviewSignals: [],
    });
    mockReserveOnboardingHandle.mockResolvedValue('coolartist1');
    mockFetchArtistBySpotifyUrl.mockResolvedValue(null);
  });

  it.each(['error', 'timeout', '429', 'breaker open', 'not configured'])(
    'POST claim saves a new artist with Spotify knocked out: %s',
    async reason => {
      const { POST } = await import('@/app/api/onboarding/claim/route');
      const name = 'Invented Lunar Finch';
      mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
        artist: null,
        scratchName: name,
        handle: 'lunarfinch',
        socialLinks: [],
        interviewSignals: [],
        profileDraft: {
          ...emptyOnboardingProfileDraft(),
          activeRole: 'artist',
        },
      });
      const failure = Object.assign(new Error(reason), {
        status: reason === '429' ? 429 : undefined,
        code: reason === 'error' ? 'ECONNRESET' : 'SPOTIFY_UNAVAILABLE',
        circuitState: reason === 'breaker open' ? 'open' : undefined,
      });
      spotify.searchArtists.mockRejectedValue(failure);
      for (const rows of [
        [{ id: 'conv_1', createdAt: new Date() }],
        waitlistDecisionMessageRows(),
      ]) {
        mockDbSelect.mockReturnValueOnce({
          from: () => ({ where: () => ({ orderBy: async () => rows }) }),
        });
      }
      queueProfileUpdate({ id: 'conv_1' });
      setupOwnedConversationAndMessages();
      setupExistingProfileSelect(null);
      const [insert] = queueProfileInsert({ id: 'profile-1' });
      const { claimValues, userSet } = queuePostPersistWrites({
        email: 'finch@example.com',
      });
      mockDbInsert.mockReturnValueOnce({ values: vi.fn() });
      const request = new Request('http://localhost/api/onboarding/claim', {
        method: 'POST',
      });
      async function claimDuringTimeout() {
        vi.useFakeTimers();
        try {
          const started = Promise.withResolvers<void>();
          spotify.searchArtists.mockImplementationOnce(() => {
            started.resolve();
            return new Promise(() => {});
          });
          const pending = POST(request);
          await started.promise;
          await vi.advanceTimersByTimeAsync(3000);
          return await pending;
        } finally {
          vi.useRealTimers();
        }
      }
      const response =
        reason === 'timeout' ? await claimDuringTimeout() : await POST(request);
      expect(spotify.searchArtists).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        proofPending: true,
        readyForCheckout: true,
      });
      expect(insert).toHaveBeenCalledWith(
        expect.objectContaining({
          isPublic: false,
          isClaimed: true,
          userId: 'user_1',
          username: 'lunarfinch',
          displayName: name,
          settings: expect.objectContaining({
            claimNameHold: { name, requestedAt: expect.any(String) },
            onboarding: expect.objectContaining({
              profileDraft: expect.objectContaining({ activeRole: 'artist' }),
              selectedSpotifyArtistId: null,
            }),
          }),
        })
      );
      expect(userSet).toHaveBeenCalledWith(
        expect.objectContaining({ activeProfileId: 'profile-1' })
      );
      expect(claimValues).toHaveBeenCalledWith({
        userId: 'user_1',
        creatorProfileId: 'profile-1',
        role: 'owner',
      });
      expect(spotify.queue).toHaveBeenCalledExactlyOnceWith('profile-1', null);
      expect(claimVerification.request).not.toHaveBeenCalled();
    }
  );

  it('returns a recoverable Spotify conflict without retrying the handle (JOV-7504)', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    queueProfileInsert({
      error: Object.assign(new Error('duplicate Spotify identity'), {
        code: '23505',
        constraint: 'creator_profiles_spotify_id_unique',
      }),
    });
    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).rejects.toMatchObject({
      errorCode: 'SPOTIFY_IDENTITY_CONFLICT',
      status: 409,
    });
    expect(mockReserveOnboardingHandle).not.toHaveBeenCalled();
    expect(mockRevenueFailure).toHaveBeenCalledWith({
      reportingOwner: 'profile-claim',
      stage: 'profile_claim',
      severity: 'blocked',
      userId: 'user_1',
      error: expect.objectContaining({
        errorCode: 'SPOTIFY_IDENTITY_CONFLICT',
      }),
    });
  });

  it('refuses to overwrite an owned profile identity from a stale transcript', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: { id: 'selected_artist', name: 'Synthetic artist', genres: [] },
      handle: 'coolartist',
      socialLinks: [],
      interviewSignals: [],
    });
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect({
      id: 'profile_owned',
      userId: 'user_1',
      spotifyId: 'original_artist',
    });
    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).rejects.toMatchObject({ errorCode: 'SPOTIFY_IDENTITY_CONFLICT' });
    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it('fails closed with UNAUTHORIZED when userId is empty (no profile created)', async () => {
    await expect(
      materializeClaimedOnboardingProfile({
        userId: '',
        conversationId: 'conv_1',
        ipAddress: null,
        userAgent: null,
      })
    ).rejects.toMatchObject({
      errorCode: 'UNAUTHORIZED',
      status: 401,
    });

    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockRecordFunnelStep).not.toHaveBeenCalled();
  });

  it('blocks non-owners when the conversation belongs to another user', async () => {
    setupConversationSelect({ id: 'conv_1', userId: 'other_user' });

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).rejects.toMatchObject({
      errorCode: 'FORBIDDEN',
      status: 403,
    });

    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockRecordFunnelStep).not.toHaveBeenCalled();
    expect(mockReserveOnboardingHandle).not.toHaveBeenCalled();
  });

  it('skips when chat state has no materializable profile data', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: null,
      handle: null,
      socialLinks: [],
      interviewSignals: [],
    });
    setupOwnedConversationAndMessages();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: null,
      handle: null,
      status: 'skipped',
    });

    expect(mockDbSelect).toHaveBeenCalledTimes(2);
    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockRecordFunnelStep).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'customer',
      owner: { email: 'artist@band.com' },
      cohort: 'customer',
    },
    {
      label: 'synthetic',
      owner: { email: 'auth-surface-qa@test.jovie.com' },
      cohort: 'synthetic',
    },
    { label: 'unknown email', owner: { email: null }, cohort: 'unattributed' },
    { label: 'missing owner row', owner: null, cohort: 'unattributed' },
  ])(
    'records the verified $label claim without contact data',
    async ({ owner, cohort }) => {
      setupOwnedConversationAndMessages();
      setupExistingProfileSelect(null);
      queueProfileInsert({ id: 'profile_new' });
      const { userWhere, userReturning } = queuePostPersistWrites(owner);

      await expect(
        materializeClaimedOnboardingProfile(publicClaimInput)
      ).resolves.toEqual({
        profileId: 'profile_new',
        handle: 'coolartist',
        status: 'created',
      });

      expect(userWhere).toHaveBeenCalledWith({ eq: ['users.id', 'user_1'] });
      expect(userReturning).toHaveBeenCalledWith({ email: 'users.email' });
      expect(mockRecordFunnelStep).toHaveBeenCalledTimes(1);
      expect(mockRecordFunnelStep).toHaveBeenCalledWith({
        funnel: 'artist_signup',
        step: 'claim_complete',
        cohort,
      });
      // Golden-path "page claimed" is keyed to the consented journey cookie.
      expect(mockRecordArtistOfferStage).toHaveBeenCalledWith(
        '9b0c2f4e-1d2a-4c3b-8e5f-0a1b2c3d4e5f',
        'claimed'
      );
    }
  );

  it('saves the typed name independently of the chosen handle', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValueOnce({
      artist: null,
      scratchName: 'Nora Vale',
      handle: 'noravalemusic',
      socialLinks: [],
      interviewSignals: [],
    });
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [inserted] = queueProfileInsert({ id: 'profile_new' });
    queuePostPersistWrites();
    await materializeClaimedOnboardingProfile(claimInput);
    expect(inserted).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: 'Nora Vale',
        username: 'noravalemusic',
      })
    );
  });

  it('creates a profile using the proposed handle without a pre-insert availability check', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    queueProfileInsert({ id: 'profile_new' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(claimInput)
    ).resolves.toEqual({
      profileId: 'profile_new',
      handle: 'coolartist',
      status: 'created',
    });

    expect(mockReserveOnboardingHandle).not.toHaveBeenCalled();
  });

  it('imports Spotify image without a paid lookup while creating the live profile', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: 'spotify_1',
        name: 'Luna Waves',
        url: 'https://open.spotify.com/artist/spotify_1',
        imageUrl: 'https://i.scdn.co/image/luna.jpg',
        followers: 42_000,
        popularity: 61,
        genres: ['indie pop', 'dream pop'],
      },
      handle: 'lunawaves',
      socialLinks: [],
      interviewSignals: [],
    });
    mockFetchArtistBySpotifyUrl.mockResolvedValue({
      type: 'artist',
      name: 'Luna Waves',
      image: { url: 'https://i.scdn.co/image/luna-musicfetch.jpg' },
      bio: '  Luna Waves makes late-night pop from Los Angeles.  ',
      services: {},
    });

    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [profileInsertValues] = queueProfileInsert({ id: 'profile_new' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: 'profile_new',
      handle: 'lunawaves',
      status: 'created',
    });

    expect(mockFetchArtistBySpotifyUrl).not.toHaveBeenCalled();
    expect(profileInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        avatarUrl: 'https://i.scdn.co/image/luna.jpg',
        displayName: 'Luna Waves',
        genres: ['indie pop', 'dream pop'],
        isClaimed: true,
        isPublic: true,
        spotifyFollowers: 42_000,
        spotifyId: 'spotify_1',
        spotifyPopularity: 61,
        spotifyUrl: 'https://open.spotify.com/artist/spotify_1',
      })
    );
    // JOV-9758: attaching the artist must also schedule their catalog.
    expect(mockScheduleCatalogImport).toHaveBeenCalledWith({
      profileId: 'profile_new',
      spotifyArtistId: 'spotify_1',
      spotifyArtistUrl: 'https://open.spotify.com/artist/spotify_1',
      userId: 'user_1',
    });
  });

  it('holds a high-reach artist for verification instead of attaching it', async () => {
    claimVerification.getReach.mockResolvedValueOnce(1_800_000);
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: 'spotify_famous',
        name: 'Famous Artist',
        url: 'https://open.spotify.com/artist/spotify_famous',
        imageUrl: 'https://i.scdn.co/image/famous.jpg',
        followers: null,
        popularity: 90,
        genres: ['pop'],
      },
      handle: 'lunawaves',
      socialLinks: [],
      interviewSignals: [],
    });

    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [profileInsertValues] = queueProfileInsert({ id: 'profile_new' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toMatchObject({ profileId: 'profile_new', status: 'created' });

    expect(mockFetchArtistBySpotifyUrl).not.toHaveBeenCalled();
    const inserted = profileInsertValues.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(inserted.spotifyId ?? null).toBeNull();
    expect(inserted.displayName).not.toBe('Famous Artist');
    expect(inserted.isPublic).toBe(false);
    expect(mockScheduleCatalogImport).not.toHaveBeenCalled();
    expect(claimVerification.request).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: 'profile_new',
        spotifyArtistId: 'spotify_famous',
        reach: 1_800_000,
        paid: false,
      })
    );
  });

  it.each([true, false])(
    'resumes an approved high-reach catalog only with the exact bound identity (linked=%s)',
    async linked => {
      const { artist, profile } = approvedArtist(linked);
      claimVerification.lookup.mockResolvedValueOnce({
        followers: artist.followers,
        name: null,
      });
      mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
        artist,
        handle: 'signalmoon',
        socialLinks: [],
        interviewSignals: [],
      });
      setupOwnedConversationAndMessages();
      setupExistingProfileSelect(profile);
      queueProfileUpdate(profile);
      queuePostPersistWrites();
      await materializeClaimedOnboardingProfile(claimInput);
      expect(mockScheduleCatalogImport).toHaveBeenCalledTimes(linked ? 1 : 0);
      if (linked)
        expect(mockScheduleCatalogImport).toHaveBeenCalledWith({
          userId: 'user_1',
          profileId: profile.id,
          spotifyArtistId: artist.id,
          spotifyArtistUrl: artist.url,
        });
    }
  );

  it('finishes the claim with Spotify fields when MusicFetch is vendor-unavailable', async () => {
    const captureError = vi.spyOn(tracking, 'captureError');
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: 'spotify_1',
        name: 'Luna Waves',
        url: 'https://open.spotify.com/artist/spotify_1',
        imageUrl: 'https://i.scdn.co/image/luna.jpg',
        followers: 42_000,
        popularity: 61,
        genres: ['indie pop'],
      },
      handle: 'lunawaves',
      socialLinks: [],
      interviewSignals: [],
    });
    const vendorUnavailable = new Error('MusicFetch vendor unavailable');
    vendorUnavailable.name = 'MusicfetchRequestError';
    (vendorUnavailable as Error & { statusCode: number }).statusCode = 401;
    mockFetchArtistBySpotifyUrl.mockRejectedValue(vendorUnavailable);

    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [profileInsertValues] = queueProfileInsert({ id: 'profile_new' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: 'profile_new',
      handle: 'lunawaves',
      status: 'created',
    });

    expect(captureError).not.toHaveBeenCalled();
    expect(profileInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        avatarUrl: 'https://i.scdn.co/image/luna.jpg',
        displayName: 'Luna Waves',
        isClaimed: true,
        isPublic: true,
        spotifyId: 'spotify_1',
        spotifyUrl: 'https://open.spotify.com/artist/spotify_1',
      })
    );
    expect(profileInsertValues).toHaveBeenCalledWith(
      expect.not.objectContaining({ bio: expect.any(String) })
    );
  });

  it('retries with a reserved handle when INSERT hits a username unique violation', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    queueProfileInsert([
      { error: HANDLE_UNIQUE_VIOLATION },
      { id: 'profile_retried' },
    ]);
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: 'profile_retried',
      handle: 'coolartist1',
      status: 'created',
    });

    expect(mockReserveOnboardingHandle).toHaveBeenCalledTimes(1);
    expect(mockReserveOnboardingHandle).toHaveBeenCalledWith(
      'coolartist',
      'user_1'
    );
  });

  it('reserves a fallback handle when the proposed handle is invalid', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: 'spotify_1',
        name: 'The Weeknd',
        url: 'https://open.spotify.com/artist/1',
        imageUrl: null,
        followers: null,
        popularity: null,
        genres: [],
      },
      handle: '@@@',
      socialLinks: [],
      interviewSignals: [],
    });
    mockReserveOnboardingHandle.mockResolvedValue('theweeknd');

    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    queueProfileInsert({ id: 'profile_reserved' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toMatchObject({
      profileId: 'profile_reserved',
      handle: 'theweeknd',
      status: 'created',
    });

    expect(mockReserveOnboardingHandle).toHaveBeenCalledWith(
      'The Weeknd',
      'user_1'
    );
  });

  it('updates an existing profile and retries on handle conflict', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect({
      id: 'profile_existing',
      userId: 'user_1',
      displayName: 'Cool Artist',
      displayNameLocked: false,
      claimedAt: null,
      onboardingCompletedAt: null,
      settings: {},
      avatarLockedByUser: false,
      avatarUrl: null,
    });

    queueProfileUpdate([
      { error: HANDLE_UNIQUE_VIOLATION },
      { id: 'profile_existing' },
    ]);
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: 'profile_existing',
      handle: 'coolartist1',
      status: 'updated',
    });

    expect(mockReserveOnboardingHandle).toHaveBeenCalledTimes(1);
  });
});

describe('materializeClaimedOnboardingProfile — reserved waitlist hold (JOV-7204)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIdentityConflict.mockReset();
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: null,
      handle: 'coolartist',
      socialLinks: [],
      interviewSignals: [],
    });
    mockReserveOnboardingHandle.mockResolvedValue('coolartist1');
    mockFetchArtistBySpotifyUrl.mockResolvedValue(null);
  });

  it.each(['artist', 'author', 'creator', 'expert', 'founder'] as const)(
    'reserves a %s draft without an invented artist classification',
    async role => {
      const profileDraft = advanceOnboardingProfileDraft(
        emptyOnboardingProfileDraft(),
        { id: 'role', text: `I am a ${role}. I want a useful profile` }
      );
      mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
        artist: null,
        handle: 'mywork',
        socialLinks: [],
        interviewSignals: [],
        profileDraft,
      });
      setupOwnedConversationAndMessages();
      setupExistingProfileSelect(null);
      const [insertValues] = queueProfileInsert({ id: 'profile_reserved' });
      queueReservedPostPersistWrites();
      await materializeClaimedOnboardingProfile({
        userId: 'user_1',
        conversationId: 'conv_1',
        ipAddress: null,
        userAgent: null,
        visibility: 'reserved',
        waitlistEntryId: 'entry_1',
      });
      expect(insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          creatorType: role === 'artist' ? 'artist' : 'creator',
          isPublic: false,
          isClaimed: false,
          settings: expect.objectContaining({
            onboarding: expect.objectContaining({ profileDraft }),
          }),
        })
      );
    }
  );

  it('creates a hidden, unclaimed profile that holds the handle for the waitlist entry', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [insertValues] = queueProfileInsert({ id: 'profile_reserved' });
    queueReservedPostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile({
        userId: 'user_1',
        conversationId: 'conv_1',
        ipAddress: null,
        userAgent: null,
        visibility: 'reserved',
        waitlistEntryId: 'entry_1',
      })
    ).resolves.toEqual({
      profileId: 'profile_reserved',
      handle: 'coolartist',
      status: 'created',
    });

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'coolartist',
        usernameNormalized: 'coolartist',
        isPublic: false,
        isClaimed: false,
        claimedAt: null,
        onboardingCompletedAt: null,
        waitlistEntryId: 'entry_1',
      })
    );
    // No ownership-publish writes: only the conversation link update ran.
    expect(mockDbUpdate).toHaveBeenCalledTimes(1);
    // Only the profile insert + audit log — no userProfileClaims row.
    expect(mockDbInsert).toHaveBeenCalledTimes(2);
    expect(mockRecordFunnelStep).not.toHaveBeenCalled();
  });

  it('imports the matched catalog for a reserved waitlist hold too (JOV-9758)', async () => {
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: 'spotify_pianist',
        name: 'Canary Pianist',
        url: 'https://open.spotify.com/artist/spotify_pianist',
        imageUrl: null,
        followers: 42,
        popularity: 10,
        genres: ['classical piano'],
      },
      handle: 'canarypianist',
      socialLinks: [],
      interviewSignals: [],
    });
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    queueProfileInsert({ id: 'profile_reserved' });
    queueReservedPostPersistWrites();

    await materializeClaimedOnboardingProfile({
      userId: 'user_1',
      conversationId: 'conv_1',
      ipAddress: null,
      userAgent: null,
      visibility: 'reserved',
      waitlistEntryId: 'entry_1',
    });

    expect(mockScheduleCatalogImport).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: 'profile_reserved',
        spotifyArtistId: 'spotify_pianist',
      })
    );
  });

  it('refuses a second claimant the held handle and reserves a fallback instead', async () => {
    setupOwnedConversationAndMessages('user_2');
    setupExistingProfileSelect(null);
    queueProfileInsert([
      { error: HANDLE_UNIQUE_VIOLATION },
      { id: 'profile_second' },
    ]);
    queueReservedPostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile({
        userId: 'user_2',
        conversationId: 'conv_1',
        ipAddress: null,
        userAgent: null,
        visibility: 'reserved',
        waitlistEntryId: 'entry_2',
      })
    ).resolves.toEqual({
      profileId: 'profile_second',
      handle: 'coolartist1',
      status: 'created',
    });

    expect(mockReserveOnboardingHandle).toHaveBeenCalledWith(
      'coolartist',
      'user_2'
    );
  });

  it('publishes the held profile when the admitted claim path runs after approval', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect({
      id: 'profile_held',
      userId: 'user_1',
      displayName: null,
      displayNameLocked: false,
      isClaimed: false,
      claimedAt: null,
      onboardingCompletedAt: null,
      settings: {},
      avatarLockedByUser: false,
      avatarUrl: null,
    });
    const [setSpy] = queueProfileUpdate({ id: 'profile_held' });
    queuePostPersistWrites();

    await expect(
      materializeClaimedOnboardingProfile(publicClaimInput)
    ).resolves.toEqual({
      profileId: 'profile_held',
      handle: 'coolartist',
      status: 'updated',
    });

    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({ isPublic: true, isClaimed: true })
    );
  });
});

describe('materializeClaimedOnboardingProfile — unproven admission (private until proof)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIdentityConflict.mockReset();
    mockDeriveClaimedOnboardingStateFromMessageRows.mockReturnValue({
      artist: {
        id: '4Uwpa6zW3zzCSQvooQNksm',
        name: 'Mid Artist',
        url: 'https://open.spotify.com/artist/4Uwpa6zW3zzCSQvooQNksm',
        imageUrl: null,
        genres: [],
        followers: 3_200,
        popularity: 30,
      },
      handle: 'midartist',
      socialLinks: [],
      interviewSignals: [],
    });
    mockReserveOnboardingHandle.mockResolvedValue('midartist');
    mockFetchArtistBySpotifyUrl.mockResolvedValue(null);
  });

  it('holds the server threshold even when the visitor supplied 3200', async () => {
    setupOwnedConversationAndMessages();
    setupExistingProfileSelect(null);
    const [insertValues] = queueProfileInsert({ id: 'profile_unproven' });
    queuePostPersistWrites();

    await materializeClaimedOnboardingProfile({
      userId: 'user_1',
      conversationId: 'conv_1',
      ipAddress: null,
      userAgent: null,
    });

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ isPublic: false, isClaimed: true })
    );
    const inserted = insertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    // The catalog does not confer ownership before proof.
    expect(inserted.spotifyId).toBeUndefined();
    expect(claimVerification.request).toHaveBeenCalledWith(
      expect.objectContaining({
        spotifyArtistId: '4Uwpa6zW3zzCSQvooQNksm',
        reach: 50000,
        paid: false,
        proofOnly: true,
      })
    );
  });
});
