import 'server-only';

import { redirect } from 'next/navigation';
import { getOptionalAuth } from '@/lib/auth/cached';
import { readArtistProof } from '@/lib/claim/artist-proof.server';
import { claimStatusSignInHref, parseClaimStatusError } from './claim-status';

/** For `/claim?state=status`. Whose claim it is comes from the session only. */
export async function readClaimStatus(error: string | string[] | undefined) {
  const { userId } = await getOptionalAuth();
  if (!userId) redirect(claimStatusSignInHref());
  return {
    proof: await readArtistProof(userId),
    now: new Date(),
    error: parseClaimStatusError(error),
  };
}
