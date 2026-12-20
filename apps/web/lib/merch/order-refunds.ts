import 'server-only';

import { and, sql as drizzleSql, eq, ne } from 'drizzle-orm';
import type Stripe from 'stripe';
import { db } from '@/lib/db';
import {
  type MerchOrder,
  merchOrders,
  merchPayoutLedgerEntries,
} from '@/lib/db/schema/merch';
import { logger } from '@/lib/utils/logger';
import {
  flagRefundedPrintfulOrder,
  holdPreSubmitOrder,
  PRE_SUBMIT_ORDER_STATUSES,
  reverseMerchOrderLedger,
} from './order-state';

/**
 * Find the order a charge pays for. Before checkout completion is processed the
 * order has no payment intent recorded yet, so fall back to the merch_order_id
 * Stripe copies from the PaymentIntent's metadata onto the charge.
 */
async function findMerchOrderForCharge(
  charge: Stripe.Charge,
  paymentIntentId: string
): Promise<MerchOrder | null> {
  const [byPaymentIntent] = await db
    .select()
    .from(merchOrders)
    .where(eq(merchOrders.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  if (byPaymentIntent) return byPaymentIntent;

  const orderId = charge.metadata?.merch_order_id;
  if (!orderId) return null;
  const [byMetadata] = await db
    .select()
    .from(merchOrders)
    .where(eq(merchOrders.id, orderId))
    .limit(1);
  if (!byMetadata) {
    logger.warn('[merch] Charge reversal for an unknown merch order', {
      orderId,
      chargeId: charge.id,
    });
    return null;
  }
  if (
    byMetadata.stripePaymentIntentId &&
    byMetadata.stripePaymentIntentId !== paymentIntentId
  ) {
    logger.warn(
      '[merch] Reversal metadata names an order paid by another intent',
      {
        orderId,
        chargeId: charge.id,
      }
    );
    return null;
  }
  return byMetadata;
}

export async function handleMerchChargeRefunded(
  charge: Stripe.Charge
): Promise<void> {
  const paymentIntentId =
    typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : charge.payment_intent?.id;
  if (!paymentIntentId) return;

  const existingOrder = await findMerchOrderForCharge(charge, paymentIntentId);
  if (!existingOrder) return;

  const amountRefundedCents = charge.amount_refunded ?? 0;
  const amountCents = charge.amount ?? 0;
  const isFullRefund = amountCents > 0 && amountRefundedCents >= amountCents;
  if (!isFullRefund) {
    const now = new Date();
    const error = `Partial charge reversal detected (${amountRefundedCents}/${amountCents}); manual merch payout review required`;
    if (PRE_SUBMIT_ORDER_STATUSES.has(existingOrder.status)) {
      await holdPreSubmitOrder(existingOrder.id, error);
    } else {
      await db
        .update(merchOrders)
        .set({ error, updatedAt: now })
        .where(
          and(
            eq(merchOrders.id, existingOrder.id),
            ne(merchOrders.status, 'refunded')
          )
        );
    }
    await db
      .update(merchPayoutLedgerEntries)
      .set({
        payoutStatus: 'held_for_refund_window',
        metadata: drizzleSql`${merchPayoutLedgerEntries.metadata} || ${JSON.stringify(
          {
            partialRefund: {
              chargeId: charge.id,
              amountRefundedCents,
              amountCents,
            },
          }
        )}::jsonb`,
        updatedAt: now,
      })
      .where(
        and(
          eq(merchPayoutLedgerEntries.merchOrderId, existingOrder.id),
          ne(merchPayoutLedgerEntries.payoutStatus, 'paid_manually'),
          ne(merchPayoutLedgerEntries.payoutStatus, 'reversed')
        )
      );
    return;
  }

  // A refund is a fact: it wins over every other state. Recording the payment
  // intent makes a refund handled before checkout completion durable; the
  // completion then sees `refunded` and neither pays nor queues fulfillment.
  const [order] = await db
    .update(merchOrders)
    .set({
      status: 'refunded',
      stripePaymentIntentId:
        existingOrder.stripePaymentIntentId ?? paymentIntentId,
      refundedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(merchOrders.id, existingOrder.id))
    .returning();

  if (!order) return;

  await reverseMerchOrderLedger(order);

  // Shipped goods are a returns matter; anything earlier may still be stopped.
  if (
    order.printfulOrderId &&
    existingOrder.status !== 'shipped' &&
    existingOrder.status !== 'delivered'
  ) {
    await flagRefundedPrintfulOrder(order.id, order.printfulOrderId);
  }
}
