import 'server-only';

import { withDbSessionTx } from '@/lib/auth/session';
import { getAuthenticatedProfile } from '@/lib/db/queries/shared';

/**
 * Resolve profile ownership from trusted membership on a pinned RLS
 * transaction. Ignore any caller-supplied profile.userId.
 */
export async function findOwnedReleaseProfile(profileId: string): Promise<{
  readonly userId: string;
  readonly profileId: string;
  readonly profileHandle: string;
} | null> {
  return withDbSessionTx(async (tx, sessionUserId) => {
    const owned = await getAuthenticatedProfile(tx, profileId, sessionUserId);
    if (!owned) return null;
    return {
      userId: sessionUserId,
      profileId: owned.id,
      profileHandle: owned.usernameNormalized,
    };
  });
}

export async function requireOwnedReleaseProfile(profileId: string) {
  const owned = await findOwnedReleaseProfile(profileId);
  if (!owned) throw new Error('Unauthorized');
  return owned;
}
