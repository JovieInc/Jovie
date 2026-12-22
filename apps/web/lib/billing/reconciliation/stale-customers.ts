/**
 * Stale Stripe customers: deleted accounts that still hold a Stripe id.
 *
 * Account deletion cancels billing before it unlinks the Stripe ids. When
 * Stripe was down it keeps them, and this daily pass retries: it cancels every
 * subscription Stripe still bills for that customer (keyed, immediate, no
 * refund), then unlinks the ids. A cancel that still fails counts as a
 * reconciliation error and raises a critical alert, so billing that outlived a
 * deletion never fails silently (billing-lifecycle TLA-ts model). Stripe
 * customers themselves are never deleted here.
 */

import { sql as drizzleSql } from 'drizzle-orm';
import { unlinkDeletedAccountBilling } from '@/lib/billing/deleted-account-billing.server';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { captureCriticalError, captureWarning } from '@/lib/error-tracking';
import {
  cancelCustomerSubscriptionsNow,
  cancelSubscriptionNow,
} from '@/lib/stripe/subscription-cancel';
import type { ReconciliationStats } from './batch-processor';

/** Rows per run; unlinking a repaired row lets the next run reach the rest. */
const STALE_CUSTOMER_BATCH = 20;

/**
 * Only deletions from this sweep's launch onward are repaired automatically.
 * Older deleted rows that still hold Stripe ids predate the delete route's
 * cancel and stay report-only, so shipping this never acts on existing
 * customers' billing without a person deciding (JOV-17624).
 */
export const STALE_CUSTOMER_REPAIR_SINCE = new Date('2026-12-19T00:00:00Z');

export async function checkStaleCustomers(
  stats: ReconciliationStats
): Promise<void> {
  const deletedUsersWithBilling = await db
    .select({
      id: users.id,
      stripeCustomerId: users.stripeCustomerId,
      stripeSubscriptionId: users.stripeSubscriptionId,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(
      drizzleSql`${users.deletedAt} IS NOT NULL AND (${users.stripeCustomerId} IS NOT NULL OR ${users.stripeSubscriptionId} IS NOT NULL)`
    )
    .limit(STALE_CUSTOMER_BATCH);

  for (const user of deletedUsersWithBilling) {
    stats.staleCustomers++;
    if (!user.deletedAt || user.deletedAt < STALE_CUSTOMER_REPAIR_SINCE) {
      await captureWarning(
        'Stale Stripe billing on an account deleted before automatic repair',
        undefined,
        {
          userId: user.id,
          stripeCustomerId: user.stripeCustomerId,
          deletedAt: user.deletedAt,
        }
      );
      continue;
    }
    try {
      if (user.stripeCustomerId) {
        await cancelCustomerSubscriptionsNow(
          user.stripeCustomerId,
          'account-deleted'
        );
      } else if (user.stripeSubscriptionId) {
        await cancelSubscriptionNow(
          user.stripeSubscriptionId,
          'account-deleted'
        );
      }
      await unlinkDeletedAccountBilling(user.id);
    } catch (error) {
      stats.errors++;
      await captureCriticalError(
        'Billing outlived a deleted account: Stripe cancel failed',
        error,
        {
          route: '/api/cron/billing-reconciliation',
          userId: user.id,
          deletedAt: user.deletedAt,
        }
      );
    }
  }
}
