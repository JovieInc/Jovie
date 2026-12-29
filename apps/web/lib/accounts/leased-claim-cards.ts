import { eq } from 'drizzle-orm';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import type { TransactionType } from '@/lib/db/client/types';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { DogfoodTmpCleanupDb } from './dogfood-tmp-cleanup';

/** One leased test account's artist claim, whose review card must close. */
export interface LeasedClaimCard {
  readonly profileId: string;
  readonly reopenCount: number;
}

/**
 * Close the claim card of every account the `leased` sweep is about to
 * remove, and return the accounts that are ready to go. The claim is read
 * right before its card closes, because a payment can reopen it as a new
 * round with a new card.
 */
export async function closeLeasedClaimCards(
  db: DogfoodTmpCleanupDb,
  match: (
    tx: TransactionType
  ) => Promise<{ readonly matched: readonly { readonly id: string }[] }>,
  closeClaimCard: ((card: LeasedClaimCard) => Promise<void>) | undefined
): Promise<ReadonlySet<string>> {
  const { matched } = await db.atomic(match);
  const ready = new Set<string>();
  for (const { id } of matched) {
    const profiles = await db.atomic(tx =>
      tx
        .select({
          profileId: creatorProfiles.id,
          settings: creatorProfiles.settings,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.userId, id))
    );
    const cards = profiles.flatMap(({ profileId, settings }) => {
      const claim = readClaimVerification(settings);
      return claim ? [{ profileId, reopenCount: claim.reopenCount ?? 0 }] : [];
    });
    if (cards.length > 0 && !closeClaimCard) continue;
    try {
      for (const card of cards) await closeClaimCard?.(card);
      ready.add(id);
    } catch {
      // Kept and counted as `skippedOpenClaimCard`; the next run retries.
    }
  }
  return ready;
}
