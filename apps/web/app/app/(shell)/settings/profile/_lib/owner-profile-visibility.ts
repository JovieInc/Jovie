import 'server-only';

import { getCachedAuth } from '@/lib/auth/cached';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { withDbSessionTx } from '@/lib/auth/session';
import {
  isClaimFrozen,
  isProofBlockingPublication,
} from '@/lib/claim/claim-verification';
import { isProfilePublicationCandidate } from '@/lib/routing/profile-publication-edge';

export async function getVisibilityOwnerProfileId(
  userId: string,
  profile: {
    readonly id: string;
    readonly username: string | null;
    readonly settings: unknown;
  } | null
): Promise<string | undefined> {
  if (
    !profile?.username ||
    !isProfilePublicationCandidate(profile.username) ||
    isProofBlockingPublication(profile.settings) ||
    isClaimFrozen(profile.settings)
  ) {
    return;
  }
  const auth = await getCachedAuth();
  if (auth.actorUserId || auth.userId !== userId) return;

  const access = await withDbSessionTx(
    tx => getExactProfileAccess(tx, userId, profile.id),
    { clerkUserId: userId }
  );
  if (access.ok && access.ownerUserId === userId) return access.profileId;
}
