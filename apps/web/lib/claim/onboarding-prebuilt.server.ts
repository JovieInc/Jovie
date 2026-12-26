import 'server-only';

import { desc, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { assertOnboardingProfileOwner } from '@/lib/onboarding/ownership-gate';
import { isReservedPublicProfileIdentity } from '@/lib/profile/public-profile-identity-policy';
import {
  assertSpotifyProfileIdentityAvailable,
  PrebuiltArtistError,
  SpotifyProfileIdentityConflictError,
} from '@/lib/profile/spotify-profile-identity';
import {
  readClaimVerification,
  requiresClaimVerification,
} from './claim-verification';
import { readPendingClaimContext } from './context';
import { claimPrebuiltProfileForUser } from './finalize';
import { prepareSelfServeClaimProof } from './self-serve-claim-proof.server';

// Called only under both the artist and owner locks, for the server-confirmed
// artist of an authenticated conversation. Never attach a high/unknown reach
// identity or give a waitlist reservation access to the prebuilt row.
async function resolvePrebuiltSignup(
  tx: DbOrTransaction,
  input: {
    profileId: string;
    userId: string;
    artistId: string;
    reach: number;
    reserved: boolean;
    hasClaimedProfile: boolean;
    now: Date;
  }
) {
  const [row] = await tx
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, input.profileId))
    .for('update')
    .limit(1);
  if (
    !row ||
    row.userId !== null ||
    row.isClaimed !== false ||
    row.spotifyId !== input.artistId ||
    isReservedPublicProfileIdentity(row.usernameNormalized)
  ) {
    throw new SpotifyProfileIdentityConflictError();
  }
  await assertSpotifyProfileIdentityAvailable(tx, input.artistId, row.id);
  if (
    input.reserved ||
    input.reach < 0 ||
    requiresClaimVerification(input.reach)
  )
    return null;

  const pending = await readPendingClaimContext({
    username: row.usernameNormalized,
  });
  if (
    input.hasClaimedProfile ||
    requiresClaimVerification(row.spotifyFollowers) ||
    pending?.mode !== 'direct_profile' ||
    pending.creatorProfileId !== row.id ||
    pending.expectedSpotifyArtistId !== row.spotifyId ||
    readClaimVerification(row.settings)
  ) {
    throw new SpotifyProfileIdentityConflictError();
  }
  const proof = prepareSelfServeClaimProof({
    profile: {
      id: row.id,
      handle: row.usernameNormalized,
      isAdmin: false,
      spotifyId: row.spotifyId,
    },
    settings: row.settings ?? {},
    spotifyArtistId: input.artistId,
    artistName: row.displayName,
    followers: input.reach,
    directClaim: true,
    now: input.now,
  });
  if (!proof.proofPending) throw new SpotifyProfileIdentityConflictError();
  await claimPrebuiltProfileForUser(tx, {
    userId: input.userId,
    creatorProfileId: row.id,
    expectedUsername: row.usernameNormalized,
    displayName: row.displayName ?? row.username,
    source: 'direct_profile_spotify_match',
    finalizeOnboarding: true,
    publish: false,
  });
  await proof.recordCreated(tx);
  // Read back the claim helper's structured-credit changes before adding proof.
  const [claimed] = await tx
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, row.id))
    .limit(1);
  if (claimed?.userId !== input.userId)
    throw new SpotifyProfileIdentityConflictError();
  const [secured] = await tx
    .update(creatorProfiles)
    .set({ isPublic: false, settings: proof.apply(claimed.settings ?? {}) })
    .where(eq(creatorProfiles.id, row.id))
    .returning();
  if (!secured || secured.isPublic !== false)
    throw new SpotifyProfileIdentityConflictError();
  return secured;
}

type CreatorProfile = typeof creatorProfiles.$inferSelect;
async function fetchExistingProfile(
  userId: string,
  database: DbOrTransaction
): Promise<CreatorProfile | null> {
  const [profile] = await database
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.userId, userId))
    .orderBy(
      desc(creatorProfiles.isClaimed),
      desc(creatorProfiles.onboardingCompletedAt),
      desc(creatorProfiles.updatedAt)
    )
    .limit(1)
    .for('update');

  return profile ?? null;
}

export async function resolveSignupProfile(
  tx: DbOrTransaction,
  {
    userId,
    targetSpotifyId,
    unproven,
    reserved,
    now,
    verification,
  }: {
    userId: string;
    targetSpotifyId: string | null;
    unproven: boolean;
    reserved: boolean;
    now: Date;
    verification: { reach: number; spotifyArtistId: string } | null;
  }
) {
  const existingProfile = await fetchExistingProfile(userId, tx);
  if (existingProfile) {
    assertOnboardingProfileOwner({
      authenticatedUserId: userId,
      profileOwnerUserId: existingProfile.userId,
    });
  }
  if (targetSpotifyId) {
    if (
      existingProfile?.spotifyId &&
      existingProfile.spotifyId !== targetSpotifyId
    ) {
      throw new SpotifyProfileIdentityConflictError();
    }
    try {
      await assertSpotifyProfileIdentityAvailable(
        tx,
        targetSpotifyId,
        existingProfile?.id ?? null
      );
    } catch (error) {
      if (
        !(error instanceof PrebuiltArtistError) ||
        !unproven ||
        !verification ||
        verification.spotifyArtistId !== targetSpotifyId ||
        existingProfile?.spotifyId
      )
        throw error;
      const claimed = await resolvePrebuiltSignup(tx, {
        profileId: error.profileId,
        userId,
        artistId: targetSpotifyId,
        reach: verification.reach,
        reserved,
        hasClaimedProfile: existingProfile?.isClaimed === true,
        now,
      });
      if (claimed) return claimed;
    }
  }

  return existingProfile;
}
