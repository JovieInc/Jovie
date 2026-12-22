import 'server-only';

import { and, eq } from 'drizzle-orm';
import { invalidateProxyUserStateCache } from '@/lib/auth/proxy-state';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import { waitlistEntries } from '@/lib/db/schema/waitlist';
import { logger } from '@/lib/utils/logger';
import { insertWaitlistAuditLog } from '@/lib/waitlist/audit';
import { isWaitlistPendingStatus } from '@/lib/waitlist/state-machine';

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

      const [entry] = await tx
        .select({ status: waitlistEntries.status })
        .from(waitlistEntries)
        .where(eq(waitlistEntries.id, user.waitlistEntryId))
        .for('update')
        .limit(1);
      if (!entry || !isWaitlistPendingStatus(entry.status)) return true;
      await tx
        .update(waitlistEntries)
        .set({
          status: 'approved',
          approvedAt: now,
          statusReason: 'paid_subscription',
          updatedAt: now,
        })
        .where(eq(waitlistEntries.id, user.waitlistEntryId));
      await insertWaitlistAuditLog(tx, {
        waitlistEntryId: user.waitlistEntryId,
        fromStatus: entry.status,
        toStatus: 'approved',
        reason: 'paid_subscription',
      });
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
        logger.warn(
          '[waitlist] paid admission cache invalidation failed',
          error
        );
      })
    )
  );
  return { admitted: true };
}
