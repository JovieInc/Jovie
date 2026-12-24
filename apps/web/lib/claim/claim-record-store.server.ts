import 'server-only';

import { eq } from 'drizzle-orm';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  type ClaimVerificationRecord,
  readClaimVerification,
  withClaimVerification,
} from './claim-verification';

/**
 * Change one claim under a row lock, so payment, proof and reach resolution
 * each build on the latest record. Null when the claim is no longer the one the
 * caller read, or no longer belongs to the expected account.
 */
export async function persistClaimChange(input: {
  readonly profileId: string;
  readonly expected: Pick<
    ClaimVerificationRecord,
    'spotifyArtistId' | 'requestedAt'
  >;
  readonly expectedUserId?: string | null;
  readonly actorId?: string;
  readonly change: (
    current: ClaimVerificationRecord
  ) => ClaimVerificationRecord | null;
}) {
  return runAtomicDbOperation(
    async tx => {
      const [row] = await tx
        .select({
          settings: creatorProfiles.settings,
          handle: creatorProfiles.usernameNormalized,
          userId: creatorProfiles.userId,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, input.profileId))
        .for('update')
        .limit(1);
      const current = row ? readClaimVerification(row.settings) : null;
      if (
        !row ||
        !current ||
        current.spotifyArtistId !== input.expected.spotifyArtistId ||
        current.requestedAt !== input.expected.requestedAt ||
        (input.expectedUserId !== undefined &&
          row.userId !== input.expectedUserId)
      )
        return null;
      const next = input.change(current);
      if (next)
        await tx
          .update(creatorProfiles)
          .set({
            settings: withClaimVerification(row.settings, next),
            updatedAt: new Date(),
          })
          .where(eq(creatorProfiles.id, input.profileId));
      return {
        record: next ?? current,
        transitioned: Boolean(next),
        handle: row.handle,
      };
    },
    { actorId: input.actorId ?? 'claim-payment', system: true, retry: 'never' }
  );
}
