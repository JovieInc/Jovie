import 'server-only';

import { and, eq } from 'drizzle-orm';
import { invalidateProxyUserStateCache } from '@/lib/auth/proxy-state';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import { captureWarning } from '@/lib/error-tracking';
import { logger } from '@/lib/utils/logger';
import { approvePaidWaitlistEntryInTx } from '@/lib/waitlist/approval';

/**
 * A verified paid subscription admits its buyer. Anyone may check out the
 * self-serve Pro offer (price: lib/config/plan-prices.ts); once Stripe's signed webhook confirms the subscription is
 * active, a still-pending account moves to `waitlist_approved` so the gate
 * never holds a paying customer on the waitlist. The update only matches
 * `waitlist_pending`, so it can never downgrade a further-along user or
 * touch a suspended or banned account.
 *
 * The buyer's waitlist entry moves with them: sign-up completion requires an
 * approved entry, and the drain must not pick up someone who already paid.
 * The audit row is a system one, so payment never counts as proof of identity.
 *
 * Call only from the verified Stripe webhook path, after the entitlement
 * write has succeeded.
 */
export async function admitPaidUser(input: {
  readonly appUserId: string;
  readonly cacheKeys: readonly string[];
}): Promise<{ readonly admitted: boolean }> {
  const admitted = await runAtomicDbOperation(
    async tx => {
      const now = new Date();
      const [user] = await tx
        .update(users)
        .set({ userStatus: 'waitlist_approved', updatedAt: now })
        .where(
          and(
            eq(users.id, input.appUserId),
            eq(users.userStatus, 'waitlist_pending')
          )
        )
        .returning({ waitlistEntryId: users.waitlistEntryId });
      if (!user) return false;
      if (!user.waitlistEntryId) return true;

      await approvePaidWaitlistEntryInTx(tx, user.waitlistEntryId, now);
      return true;
    },
    { actorId: 'paid-admission', system: true, retry: 'never' }
  );

  if (!admitted) return { admitted: false };

  // The proxy caches gate state per identity; bust every key the buyer may be
  // cached under so the next request is routed as admitted.
  await Promise.all(
    [...new Set([input.appUserId, ...input.cacheKeys])].map(key =>
      invalidateProxyUserStateCache(key).catch(error => {
        void captureWarning(
          '[waitlist] paid admission cache invalidation failed',
          undefined,
          { operation: 'waitlist/paid-admission' }
        );

        logger.warn(
          '[waitlist] paid admission cache invalidation failed',
          error
        );
      })
    )
  );
  return { admitted: true };
}
