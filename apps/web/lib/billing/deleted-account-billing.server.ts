/**
 * The one write that unlinks Stripe ids from a deleted account, used by the
 * account deletion route and the stale-customer sweep once Stripe has
 * confirmed every billable subscription is cancelled (billing-lifecycle
 * TLA-ts model). Guarded on deleted_at so it can never touch a live account.
 */
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';

type UsersWriter = Pick<typeof db, 'update'>;

export async function unlinkDeletedAccountBilling(
  userId: string,
  writer: UsersWriter = db
): Promise<void> {
  await writer
    .update(users)
    .set({
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, userId), isNotNull(users.deletedAt)));
}
