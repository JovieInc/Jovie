import 'server-only';

import { and, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { getOptionalAuth } from '@/lib/auth/cached';
import { loadUpgradePreview } from '@/lib/billing/upgrade-preview.server';
import { readArtistProof } from '@/lib/claim/artist-proof.server';
import {
  readClaimVerification,
  readNameHold,
} from '@/lib/claim/claim-verification';
import { isReachHold } from '@/lib/claim/reach-hold';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import {
  claimStatusSignInHref,
  claimView,
  parseClaimStatusError,
} from './claim-status';

/** For `/claim?state=status`. Whose claim it is comes from the session only. */
export async function readClaimStatus(error: string | string[] | undefined) {
  const { userId } = await getOptionalAuth();
  if (!userId) redirect(claimStatusSignInHref());
  const proof = await readArtistProof(userId);
  // Reach holds are deliberately not proofs. Never expose the proof actions
  // until the existing recheck has resolved the hold.
  const waitingForSpotify =
    !proof &&
    (
      await db
        .select({ settings: creatorProfiles.settings })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.userId, userId))
    ).some(
      row =>
        readNameHold(row.settings) ||
        isReachHold(readClaimVerification(row.settings))
    );
  const [profile] =
    proof && (proof.stage === 'approved' || proof.stage === 'being_checked')
      ? await db
          .select({
            id: creatorProfiles.id,
            username: creatorProfiles.usernameNormalized,
            displayName: creatorProfiles.displayName,
            avatarUrl: creatorProfiles.avatarUrl,
            isPublic: creatorProfiles.isPublic,
            isVerified: creatorProfiles.isVerified,
          })
          .from(creatorProfiles)
          .where(
            and(
              eq(creatorProfiles.id, proof.profileId),
              eq(creatorProfiles.userId, userId)
            )
          )
      : [];
  const preview = profile ? await loadUpgradePreview(profile) : null;
  const canRequestBadge =
    profile?.isPublic && !profile.isVerified && proof?.stage === 'approved'
      ? (await getCurrentUserEntitlements()).canBeVerified
      : false;
  const now = new Date();
  return {
    proof: proof ? claimView(proof, now) : null,
    preview,
    canRequestBadge,
    isPublic: profile?.isPublic === true,
    waitingForSpotify,
    now,
    error: parseClaimStatusError(error),
  };
}
