import { describe, expect, it } from 'vitest';
import {
  CanonicalUserState,
  resolveCanonicalState,
} from '@/lib/auth/canonical-user-state';
import {
  buildSelfServeClaimProof,
  isProofBlockingPublication,
  markVerifiedByProof,
} from '@/lib/claim/claim-verification';
import type { CreatorProfile } from '@/lib/db/schema/profiles';
import { profileIsPublishable, selectDashboardProfile } from './server';

const now = new Date('2026-11-30T00:00:00.000Z');
const pendingProof = buildSelfServeClaimProof({
  settings: {},
  spotifyArtistId: 'synthetic-artist',
  artistName: 'Synthetic Artist',
  followers: 50_000,
  proofCode: 'synthetic-proof',
  now,
});
const pendingSettings = { claimVerification: pendingProof };
const verifiedSettings = {
  claimVerification: markVerifiedByProof(pendingProof, 'dns', now),
};

function makeProfile(overrides: Partial<CreatorProfile> = {}): CreatorProfile {
  return {
    id: 'profile-1',
    userId: 'user-1',
    waitlistEntryId: null,
    creatorType: 'artist',
    roles: ['artist'],
    username: 'synthetic-artist',
    usernameNormalized: 'synthetic-artist',
    displayName: 'Synthetic Artist',
    bio: null,
    careerHighlights: null,
    targetPlaylists: null,
    venmoHandle: null,
    avatarUrl: null,
    spotifyUrl: null,
    appleMusicUrl: null,
    youtubeUrl: null,
    spotifyId: 'synthetic-artist',
    spotifyReleaseSyncAttemptedAt: null,
    spotifyReleaseSyncedAt: null,
    appleMusicId: null,
    youtubeMusicId: null,
    deezerId: null,
    tidalId: null,
    soundcloudId: null,
    musicbrainzId: null,
    bandsintownArtistName: null,
    bandsintownApiKey: null,
    isPublic: true,
    ownerPublicationChoice: null,
    isVerified: false,
    isFeatured: false,
    marketingOptOut: false,
    isClaimed: true,
    claimToken: null,
    claimedAt: now,
    claimTokenExpiresAt: null,
    claimedFromIp: null,
    claimedUserAgent: null,
    avatarLockedByUser: false,
    displayNameLocked: false,
    usernameLockedAt: null,
    ingestionStatus: 'idle',
    lastIngestionError: null,
    profileViews: 0,
    onboardingCompletedAt: now,
    settings: {},
    theme: {},
    notificationPreferences: {},
    fitScore: null,
    fitScoreBreakdown: null,
    fitScoreUpdatedAt: null,
    discoveredPixels: null,
    discoveredPixelsAt: null,
    genres: null,
    location: null,
    activeSinceYear: null,
    spotifyFollowers: null,
    spotifyPopularity: null,
    ingestionSourcePlatform: null,
    outreachStatus: 'pending',
    outreachChannel: null,
    dmSentAt: null,
    dmCopy: null,
    stripeAccountId: null,
    stripeOnboardingComplete: false,
    stripePayoutsEnabled: false,
    stripeChargesEnabled: false,
    stripeDetailsSubmitted: false,
    stripePayoutEmail: null,
    stripeConnectLastSyncedAt: null,
    stripeConnectLastEventAt: null,
    nextTaskNumber: 1,
    profileEditVersion: 1,
    smsAccessRequestedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const readinessCases: {
  name: string;
  overrides: Partial<CreatorProfile>;
  ready: boolean;
}[] = [
  {
    name: 'finished private profile waiting for ownership proof',
    overrides: { isPublic: false, settings: pendingSettings },
    ready: true,
  },
  {
    name: 'ordinary private profile',
    overrides: { isPublic: false },
    ready: false,
  },
  {
    name: 'finished profile deliberately made private by its owner',
    overrides: { isPublic: false, ownerPublicationChoice: false },
    ready: true,
  },
  {
    name: 'unfinished private profile waiting for ownership proof',
    overrides: {
      isPublic: false,
      settings: pendingSettings,
      onboardingCompletedAt: null,
    },
    ready: false,
  },
  {
    name: 'pending proof with a missing display name',
    overrides: {
      isPublic: false,
      settings: pendingSettings,
      displayName: ' ',
    },
    ready: false,
  },
  {
    name: 'verified profile that is still private',
    overrides: { isPublic: false, settings: verifiedSettings },
    ready: false,
  },
  {
    name: 'verified public profile',
    overrides: { settings: verifiedSettings },
    ready: true,
  },
  { name: 'ordinary public profile', overrides: {}, ready: true },
  {
    name: 'private profile with an invalid proof record',
    overrides: {
      isPublic: false,
      settings: { claimVerification: { proofOnly: true } },
    },
    ready: false,
  },
];

describe('profileIsPublishable dashboard readiness', () => {
  it.each(readinessCases)(
    'agrees with the auth gate for a $name without changing publication state',
    ({ overrides, ready }) => {
      const profile = makeProfile(overrides);
      const before = structuredClone(profile);
      const authState = resolveCanonicalState({
        isAuthenticated: true,
        hasDbUser: true,
        userStatus: 'active',
        waitlistEntryId: null,
        deletedAt: null,
        waitlistGateEnabled: true,
        profile: {
          ...profile,
          proofPending: isProofBlockingPublication(profile.settings),
        },
      });

      expect(authState).toBe(
        ready ? CanonicalUserState.ACTIVE : CanonicalUserState.NEEDS_ONBOARDING
      );
      expect(profileIsPublishable(profile)).toBe(ready);
      expect(profile).toEqual(before);
    }
  );

  it('requires a profile', () => {
    expect(profileIsPublishable(null)).toBe(false);
  });
});

describe('selectDashboardProfile', () => {
  it('keeps a claimed proof-pending artist ahead of a newer incomplete profile', () => {
    const pending = makeProfile({ isPublic: false, settings: pendingSettings });
    const incomplete = makeProfile({
      id: 'newer-incomplete',
      onboardingCompletedAt: null,
      updatedAt: new Date('2026-11-30T00:01:00.000Z'),
    });

    expect(selectDashboardProfile([incomplete, pending])).toBe(pending);
    expect(pending.isPublic).toBe(false);
    expect(isProofBlockingPublication(pending.settings)).toBe(true);
  });
});
