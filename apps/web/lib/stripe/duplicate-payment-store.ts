import 'server-only';
import { eq, like } from 'drizzle-orm';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import type { DuplicateSubscriptionResult } from './duplicate-subscription';

const prefix = 'billing:duplicate-payment:';

// Persist before the Stripe cancellation. Once canceled, the subscription
// disappears from the billable list, including on webhook redelivery.
export async function queueReview(review: DuplicateSubscriptionResult) {
  await withSystemIngestionSession(tx =>
    tx
      .insert(ovieOperatingKv)
      .values({
        key: prefix + review.canceledSubscriptionId,
        value: review.keptSubscriptionId,
      })
      .onConflictDoNothing()
  );
}

export async function pendingReviews(): Promise<DuplicateSubscriptionResult[]> {
  const rows = await withSystemIngestionSession(tx =>
    tx
      .select()
      .from(ovieOperatingKv)
      .where(like(ovieOperatingKv.key, prefix + '%'))
  );
  return rows.map(({ key, value }) => {
    if (typeof value !== 'string')
      throw new Error('Invalid duplicate subscription review');
    return {
      canceledSubscriptionId: key.slice(prefix.length),
      keptSubscriptionId: value,
    };
  });
}

export async function resolveReview(subscriptionId: string) {
  await withSystemIngestionSession(tx =>
    tx
      .delete(ovieOperatingKv)
      .where(eq(ovieOperatingKv.key, prefix + subscriptionId))
  );
}
