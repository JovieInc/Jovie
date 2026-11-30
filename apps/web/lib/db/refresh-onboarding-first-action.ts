import 'server-only';

import { eq } from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { withDbSessionTx } from '@/lib/auth/session';
import { ensureOnboardingFirstAction } from '@/lib/db/onboarding-first-action';
import { creatorProfiles } from '@/lib/db/schema/profiles';

/** Refresh only an existing owner handoff after import or its existing UI poll. */
export async function refreshExistingOnboardingFirstAction(input: {
  readonly userId: string;
  readonly profileId: string;
}) {
  return withDbSessionTx(
    async tx => {
      const access = await getExactProfileAccess(
        tx,
        input.userId,
        input.profileId
      );
      if (!access.ok || access.ownerUserId !== input.userId) return null;
      const [profile] = await tx
        .select({
          displayName: creatorProfiles.displayName,
          username: creatorProfiles.username,
          spotifyId: creatorProfiles.spotifyId,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, input.profileId))
        .limit(1);
      if (!profile) return null;
      const result = await ensureOnboardingFirstAction(tx, {
        ...input,
        displayName: profile.displayName ?? profile.username ?? '',
        onboardingSessionId: null,
        initialReply: '',
        existingOnly: true,
      });
      return result
        ? {
            ...result,
            pendingSource:
              result.sourceSupported &&
              !result.sourceReady &&
              Boolean(profile.spotifyId),
          }
        : null;
    },
    { clerkUserId: input.userId }
  );
}
