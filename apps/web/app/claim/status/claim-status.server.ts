import 'server-only';

import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { getOptionalAuth } from '@/lib/auth/cached';
import { readArtistProof } from '@/lib/claim/artist-proof.server';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import { isReachHold } from '@/lib/claim/reach-hold';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { claimStatusSignInHref, parseClaimStatusError } from './claim-status';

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
    ).some(row => isReachHold(readClaimVerification(row.settings)));
  return {
    proof,
    waitingForSpotify,
    now: new Date(),
    error: parseClaimStatusError(error),
  };
}
