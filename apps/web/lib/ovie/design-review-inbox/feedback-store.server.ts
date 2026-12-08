import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import type { DesignReviewFeedbackReceipt } from './contract';

const KEY_PREFIX = 'design-review-feedback:';

export async function readDesignReviewFeedbackReceipt(
  actionId: string
): Promise<DesignReviewFeedbackReceipt | null> {
  const [row] = await db
    .select({ value: ovieOperatingKv.value })
    .from(ovieOperatingKv)
    .where(eq(ovieOperatingKv.key, `${KEY_PREFIX}${actionId}`))
    .limit(1);
  if (!row?.value || typeof row.value !== 'object') return null;
  const value = row.value as Partial<DesignReviewFeedbackReceipt>;
  if (value.contract !== 'jovie.design-review-feedback/v1' || !value.ack)
    return null;
  return value as DesignReviewFeedbackReceipt;
}

export async function storeDesignReviewFeedbackReceipt(
  receipt: DesignReviewFeedbackReceipt
): Promise<void> {
  await db
    .insert(ovieOperatingKv)
    .values({ key: `${KEY_PREFIX}${receipt.actionId}`, value: receipt })
    .onConflictDoNothing();
}
