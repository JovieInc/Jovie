/**
 * Orphaned Subscription Handler
 *
 * Handles subscriptions that exist in DB but not in Stripe (deleted subscriptions).
 */

import { sql as drizzleSql, eq } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { updateUserBillingStatus } from '@/lib/stripe/customer-sync';

/**
 * Result of orphaned subscription handling.
 */
export interface OrphanedSubscriptionResult {
  success: boolean;
  action: 'downgraded' | 'cleared_id' | 'skipped';
  error?: string;
}

/**
 * Handles a user with an orphaned subscription (DB has ID but Stripe doesn't).
 * If user is Pro, downgrade them. Otherwise, just clear the subscription ID.
 *
 * @param db - Database transaction
 * @param user - User with orphaned subscription
 * @returns Result of handling operation
 */
export async function handleOrphanedSubscription(
  db: DbOrTransaction,
  user: {
    id: string;
    clerkId: string | null;
    isPro: boolean;
    stripeSubscriptionId: string;
  }
): Promise<OrphanedSubscriptionResult> {
  if (user.isPro) {
    const result = await updateUserBillingStatus({
      clerkUserId: user.clerkId ?? user.id,
      isPro: false,
      stripeSubscriptionId: null,
      // Keyed to the missing subscription, so another live subscription of
      // the customer keeps their access.
      expectedSubscriptionId: user.stripeSubscriptionId,
      eventType: 'reconciliation_fix',
      source: 'reconciliation',
      metadata: {
        reason: 'subscription_not_found_in_stripe',
        previousSubscriptionId: user.stripeSubscriptionId,
      },
    });

    return {
      success: result.success,
      action: 'downgraded',
      error: result.error,
    };
  }

  // User is not Pro - just clear the orphaned subscription ID
  await db
    .update(users)
    .set({
      stripeSubscriptionId: null,
      billingUpdatedAt: new Date(),
      billingVersion: drizzleSql`${users.billingVersion} + 1`,
    })
    .where(eq(users.id, user.id));

  return {
    success: true,
    action: 'cleared_id',
  };
}
