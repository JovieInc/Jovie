import 'server-only';

import { and, eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  referralCommissionReversals,
  referralCommissions,
} from '@/lib/db/schema/referrals';
import { logger } from '@/lib/utils/logger';

/**
 * Commission reversals. Stripe does not order a refund after the invoice.paid
 * it reverses, so a reversal is recorded per invoice and honoured whenever the
 * commission is written (formal model scripts/formal/models/refund-ordering.tla.ts).
 */

/**
 * Cancel the recorded commission for a reversed invoice, including historical
 * invoices. Keep its amount and paidAt for audit/manual recovery of prior payouts.
 * Repeated deliveries are safe; persistence failures must trigger webhook retry.
 */
export async function reverseReferralCommission(
  stripeInvoiceId: string
): Promise<void> {
  // Record the reversal first: when the refund arrives before invoice.paid
  // there is no commission yet, and recordCommission honours this record.
  await db
    .insert(referralCommissionReversals)
    .values({ stripeInvoiceId })
    .onConflictDoNothing({
      target: referralCommissionReversals.stripeInvoiceId,
    });
  await db
    .update(referralCommissions)
    .set({ status: 'cancelled' })
    .where(eq(referralCommissions.stripeInvoiceId, stripeInvoiceId));
}

/**
 * Cancel the invoice's commission when its payment was reversed.
 * Returns true when the invoice has a recorded reversal.
 */
export async function cancelCommissionIfInvoiceReversed(
  stripeInvoiceId: string
): Promise<boolean> {
  const [reversal] = await db
    .select({ stripeInvoiceId: referralCommissionReversals.stripeInvoiceId })
    .from(referralCommissionReversals)
    .where(eq(referralCommissionReversals.stripeInvoiceId, stripeInvoiceId))
    .limit(1);
  if (!reversal) return false;
  await db
    .update(referralCommissions)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(referralCommissions.stripeInvoiceId, stripeInvoiceId),
        // Same scope as reverseReferralCommission: any status but cancelled.
        ne(referralCommissions.status, 'cancelled')
      )
    );
  logger.info('Commission cancelled: invoice payment was reversed', {
    stripeInvoiceId,
  });
  return true;
}
