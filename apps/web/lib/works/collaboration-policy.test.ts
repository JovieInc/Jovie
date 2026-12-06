import { describe, expect, it } from 'vitest';
import {
  CLAIM_VERIFICATION_SCHEMA,
  type ClaimVerificationRecord,
} from '@/lib/claim/claim-verification';
import {
  COLLABORATOR_WORK_SCOPE,
  canAccessWorkData,
  decideSharedWorkAccess,
  verifiedSpotifyArtistIdFromRecord,
  type WorkCreditForAccess,
} from './collaboration-policy';

const credit = (
  overrides: Partial<WorkCreditForAccess> = {}
): WorkCreditForAccess => ({
  artistId: 'artist-erica',
  role: 'main_artist',
  spotifyId: 'sp-erica',
  creatorProfileId: null,
  ...overrides,
});

describe('decideSharedWorkAccess', () => {
  it('owner is own', () => {
    expect(
      decideSharedWorkAccess({
        ownerProfileId: 'p1',
        requester: { profileId: 'p1', verifiedSpotifyArtistId: null },
        credits: [],
      })
    ).toEqual({ kind: 'own' });
  });

  it('verified credited artist is granted', () => {
    expect(
      decideSharedWorkAccess({
        ownerProfileId: 'p1',
        requester: { profileId: 'p2', verifiedSpotifyArtistId: 'sp-erica' },
        credits: [credit()],
      })
    ).toEqual({
      kind: 'grant',
      artistId: 'artist-erica',
      source: 'verified_credit',
    });
  });

  it('bound but unverified credit is available (owner decides)', () => {
    expect(
      decideSharedWorkAccess({
        ownerProfileId: 'p1',
        requester: { profileId: 'p2', verifiedSpotifyArtistId: null },
        credits: [credit({ creatorProfileId: 'p2' })],
      })
    ).toEqual({ kind: 'available', artistId: 'artist-erica' });
  });

  it('verified as someone else is not credited', () => {
    expect(
      decideSharedWorkAccess({
        ownerProfileId: 'p1',
        requester: { profileId: 'p2', verifiedSpotifyArtistId: 'sp-other' },
        credits: [credit()],
      }).kind
    ).toBe('not_credited');
  });

  it('non-artist roles never qualify', () => {
    for (const role of [
      'producer',
      'composer',
      'mix_engineer',
      'other',
    ] as const) {
      expect(
        decideSharedWorkAccess({
          ownerProfileId: 'p1',
          requester: { profileId: 'p2', verifiedSpotifyArtistId: 'sp-erica' },
          credits: [credit({ role, creatorProfileId: 'p2' })],
        }).kind
      ).toBe('not_credited');
    }
  });
});

describe('verifiedSpotifyArtistIdFromRecord', () => {
  const base: ClaimVerificationRecord = {
    schema: CLAIM_VERIFICATION_SCHEMA,
    status: 'verified',
    spotifyArtistId: 'sp-erica',
    artistName: 'Erica',
    reach: { signal: 'spotify_followers', value: 10, threshold: 50_000 },
    requestedAt: '2026-12-01T00:00:00.000Z',
    paidAt: null,
    proofMethod: 'instagram_oauth',
  } as ClaimVerificationRecord;

  it('counts verified with real proof', () => {
    expect(verifiedSpotifyArtistIdFromRecord(base)).toBe('sp-erica');
  });

  it.each([
    'pending_verification',
    'awaiting_payment',
    'rejected',
    'disputed',
    'taken_down',
  ] as const)('does not count %s', status => {
    expect(verifiedSpotifyArtistIdFromRecord({ ...base, status })).toBeNull();
  });

  it('does not count grandfathered legacy proof', () => {
    expect(
      verifiedSpotifyArtistIdFromRecord({ ...base, proofMethod: 'legacy' })
    ).toBeNull();
  });
});

describe('COLLABORATOR_WORK_SCOPE', () => {
  it('read and never are disjoint', () => {
    const never = new Set<string>(COLLABORATOR_WORK_SCOPE.never);
    for (const dataClass of COLLABORATOR_WORK_SCOPE.read) {
      expect(never.has(dataClass)).toBe(false);
    }
  });

  it('collaborators cannot read, write or share any owner-private class', () => {
    for (const dataClass of COLLABORATOR_WORK_SCOPE.never) {
      for (const action of ['read', 'write', 'share'] as const) {
        expect(canAccessWorkData('collaborator', action, dataClass)).toBe(
          false
        );
      }
    }
  });

  it('collaborators read the work and its aggregate insights, write nothing', () => {
    expect(
      canAccessWorkData('collaborator', 'read', 'release_insights_aggregate')
    ).toBe(true);
    expect(canAccessWorkData('collaborator', 'share', 'smart_link')).toBe(true);
    expect(canAccessWorkData('collaborator', 'write', 'release_metadata')).toBe(
      false
    );
    expect(canAccessWorkData(null, 'read', 'release_metadata')).toBe(false);
    expect(canAccessWorkData('owner', 'write', 'release_metadata')).toBe(true);
  });
});
