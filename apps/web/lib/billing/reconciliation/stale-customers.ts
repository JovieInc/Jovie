/**
 * Stale Stripe customers: deleted users who still hold a Stripe customer id.
 * A light check that only reports them for manual review.
 */

import { sql as drizzleSql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { captureWarning } from '@/lib/error-tracking';
import type { ReconciliationStats } from './batch-processor';

/**
 * Check for stale Stripe customers (customers where user might be deleted)
 * This is a lighter check - just logs issues for manual review
 */
export async function checkStaleCustomers(
  stats: ReconciliationStats
): Promise<void> {
  // Find users with customer IDs but marked as deleted
  const deletedUsersWithCustomers = await db
    .select({
      id: users.id,
      clerkId: users.clerkId,
      stripeCustomerId: users.stripeCustomerId,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(
      drizzleSql`${users.deletedAt} IS NOT NULL AND ${users.stripeCustomerId} IS NOT NULL`
    )
    .limit(20);

  for (const user of deletedUsersWithCustomers) {
    stats.staleCustomers++;

    // Just log for now - don't automatically delete Stripe customers
    // This requires manual review to avoid accidental deletion
    await captureWarning(
      'Stale Stripe customer found for deleted user',
      undefined,
      {
        userId: user.id,
        clerkId: user.clerkId,
        stripeCustomerId: user.stripeCustomerId,
        deletedAt: user.deletedAt,
      }
    );
  }
}
