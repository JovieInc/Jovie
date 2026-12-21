/**
 * Shared mock harness for the claimAgentDraft tests (draft-claim.server.test.ts
 * and draft-claim.claim-lock.test.ts). Importing this module registers the
 * db, session, finalize, Spotify identity and analytics mocks, then loads the
 * module under test.
 */
import { vi } from 'vitest';

const config = vi.hoisted(() => ({
  URL_ENCRYPTION_KEY: 'claim-test-key-only',
}));
const mocks = vi.hoisted(() => ({
  selects: [] as unknown[][],
  inserts: [] as unknown[],
  updates: [] as unknown[],
  consumed: [{ id: 'draft' }] as unknown[],
  claim: vi.fn(),
  lockUser: vi.fn(),
  lockSpotify: vi.fn(),
  order: [] as string[],
  assertIdentity: vi.fn(),
  reach: vi.fn(),
  blacklisted: vi.fn(),
  handle: vi.fn(),
  track: vi.fn(),
  upsertRelease: vi.fn(),
  upsertLink: vi.fn(),
  capture: vi.fn(),
  sessionUser: 'user-1',
  gate: vi.fn(),
  markWaitlist: vi.fn(),
}));

vi.mock('@/lib/env-server', () => ({ env: config }));

const fakeDb = vi.hoisted(() => {
  function chain(
    resolveValue: () => unknown,
    onSet?: (value: unknown) => void
  ) {
    const target: Record<string, unknown> = {};
    const self = new Proxy(target, {
      get(_t, prop) {
        if (prop === 'then') {
          const value = resolveValue();
          return (resolve: (v: unknown) => void) => resolve(value);
        }
        if (prop === 'returning')
          return () => ({
            then: (resolve: (v: unknown) => void) => resolve(resolveValue()),
          });
        if (prop === 'values' || prop === 'set')
          return (value: unknown) => {
            onSet?.(value);
            return self;
          };
        return () => self;
      },
    });
    return self;
  }
  return {
    select: () => chain(() => mocks.selects.shift() ?? []),
    insert: () =>
      chain(
        () => [{ id: 'profile-1' }],
        value => mocks.inserts.push(value)
      ),
    update: () =>
      chain(
        () => mocks.consumed,
        value => mocks.updates.push(value)
      ),
  };
});

vi.mock('@/lib/db', () => ({ db: fakeDb }));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (op: (tx: unknown, userId: string) => unknown) =>
    op(fakeDb, mocks.sessionUser),
}));
vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: vi.fn(),
}));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/cache/releases', () => ({ invalidateReleaseCaches: vi.fn() }));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  lookupArtistReach: mocks.reach,
  scheduleClaimVerificationCard: vi.fn(),
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: mocks.gate,
}));
vi.mock('@/lib/waitlist/signup', () => ({
  markWaitlistSignedUpInTx: mocks.markWaitlist,
}));
vi.mock('@/lib/claim/finalize', () => ({
  claimPrebuiltProfileForUser: mocks.claim,
  lockUserProfileClaims: mocks.lockUser,
}));
vi.mock('@/lib/discography/queries', () => ({
  upsertRelease: mocks.upsertRelease,
  upsertProviderLink: mocks.upsertLink,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('@/lib/ingestion/flows/profile-operations', () => ({
  findAvailableHandle: mocks.handle,
}));
vi.mock('@/lib/profile/spotify-profile-identity', () => ({
  assertSpotifyProfileIdentityAvailable: mocks.assertIdentity,
  lockSpotifyProfileIdentity: mocks.lockSpotify,
  SpotifyProfileIdentityConflictError: class extends Error {},
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEventTx: mocks.track }));
vi.mock('@/lib/spotify/blacklist', () => ({
  isBlacklistedSpotifyId: mocks.blacklisted,
}));

import {
  agentDraftPreviewDigest,
  mintAgentClaimHandoff,
} from './claim-handoff';
import { claimAgentDraft } from './draft-claim.server';

const draftId = '9efebd98-39b7-4a77-8965-04b5aafad9ad';
const spotifyId = '4Z8W4fKeB5YxbusRsdQVPb';
function draftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: draftId,
    artistId: `spotify:${spotifyId}`,
    capabilityHash: 'c'.repeat(64),
    preview: {
      artist_id: `spotify:${spotifyId}`,
      provider: 'spotify',
      external_id: spotifyId,
      display_name: 'Signal Artist',
      source_url: `https://open.spotify.com/artist/${spotifyId}`,
      image_url: 'https://evil.example/artist.png',
      bio: null,
      genres: [],
      launch: {
        inputFingerprint: 'private',
        result: {
          release: {
            content_type: 'track',
            title: 'Signal Fire',
            artist_name: 'Signal Artist',
            release_date: '2026-11-07',
            artwork_url: 'https://i.scdn.co/image/cover',
            upc: null,
            dsp_links: {},
          },
          smart_link: {
            links: { spotify: 'https://open.spotify.com/track/x' },
          },
        },
      },
    },
    acquisition: {
      agent_source: 'mcp',
      client: 'chatgpt',
      installation_id: 'install-1',
      first_touch: {},
    },
    expiresAt: new Date(Date.now() + 86_400_000),
    claimedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}
type Row = ReturnType<typeof draftRow>;
const handoffFor = (row: Row) => mintAgentClaimHandoff(row as never);
const digestOf = (row: Row) => agentDraftPreviewDigest(row.preview);
const claim = (row: Row, userId = 'user-1', digest = digestOf(row)) =>
  claimAgentDraft(draftId, handoffFor(row), userId, digest);
const reserved = () =>
  mocks.updates.filter(
    update => (update as { claimedAt?: unknown }).claimedAt instanceof Date
  ).length;
const released = () =>
  mocks.updates.filter(
    update => (update as { claimedAt?: unknown }).claimedAt === null
  ).length;

/** Reset every mock to the default happy path; call from beforeEach. */
export function resetDraftClaimMocks() {
  vi.clearAllMocks();
  mocks.selects = [];
  mocks.inserts = [];
  mocks.updates = [];
  mocks.consumed = [{ id: draftId }];
  mocks.sessionUser = 'user-1';
  mocks.reach.mockResolvedValue({ followers: 1200, name: 'Signal Artist' });
  mocks.gate.mockResolvedValue(false);
  mocks.blacklisted.mockReturnValue(false);
  mocks.handle.mockResolvedValue('signalartist');
  mocks.track.mockResolvedValue({ ok: true });
  mocks.upsertRelease.mockResolvedValue({ id: 'release-1' });
}

export type { Row };
export {
  claim,
  digestOf,
  draftId,
  draftRow,
  fakeDb,
  handoffFor,
  mocks,
  released,
  reserved,
  spotifyId,
};
