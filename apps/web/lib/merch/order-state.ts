import 'server-only';

import { and, sql as drizzleSql, eq, inArray, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  type MerchOrder,
  merchCards,
  merchOrders,
  merchPayoutLedgerEntries,
} from '@/lib/db/schema/merch';
import { captureCriticalError } from '@/lib/error-tracking';
import { refreshMerchRank } from './service';

/**
 * Merch order state rules shared by checkout completion, refunds and the
 * fulfillment worker: which statuses each step may write from, and the guarded
 * writes a refund race needs (scripts/formal/models/merch-order.tla.ts).
 */

/**
 * A worker that crashed or stalled leaves its job `running`. After this lease
 * another run reclaims it; the per-claim `lockedBy` token fences the stale
 * worker's job writes.
 */
export const MERCH_FULFILLMENT_LEASE_MS = 15 * 60_000;
export const PRE_SUBMIT_ORDER_STATUS_LIST = [
  'checkout_created',
  'paid',
  'paid_fulfillment_hold',
  'paid_fulfillment_failed',
] as const satisfies ReadonlyArray<MerchOrder['status']>;
export const PRE_SUBMIT_ORDER_STATUSES: ReadonlySet<MerchOrder['status']> =
  new Set(PRE_SUBMIT_ORDER_STATUS_LIST);
/** Statuses checkout completion may (re)write as paid. */
export const PAYABLE_ORDER_STATUS_LIST = [
  'checkout_created',
  'paid',
] as const satisfies ReadonlyArray<MerchOrder['status']>;
/** Statuses from which a new Printful draft may be recorded. */
export const DRAFTABLE_ORDER_STATUS_LIST = [
  'paid',
  'paid_fulfillment_hold',
  'paid_fulfillment_failed',
] as const satisfies ReadonlyArray<MerchOrder['status']>;
/** Already handed to Printful: a repeat job run has nothing to do. */
export const SUBMITTED_ORDER_STATUSES: ReadonlySet<MerchOrder['status']> =
  new Set(['submitted_to_printful', 'fulfilling', 'shipped', 'delivered']);

/**
 * The order can never be fulfilled (refunded, cancelled, failed). The job is
 * closed as blocked instead of retried, and the order row is left alone.
 */
export class MerchOrderNotFulfillableError extends Error {
  constructor(orderId: string, status: MerchOrder['status']) {
    super(`Merch order ${orderId} is ${status}; not fulfilling`);
    this.name = 'MerchOrderNotFulfillableError';
  }
}

/**
 * Reverse the order's payout ledger row and the card counters it added.
 * Idempotent: only the call that flips the row to reversed touches counters.
 */
export async function reverseMerchOrderLedger(
  order: Pick<MerchOrder, 'id' | 'merchCardId' | 'quantity' | 'subtotalCents'>
): Promise<void> {
  const [reversedLedger] = await db
    .update(merchPayoutLedgerEntries)
    .set({
      payoutStatus: 'reversed',
      reversedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(merchPayoutLedgerEntries.merchOrderId, order.id),
        ne(merchPayoutLedgerEntries.payoutStatus, 'reversed')
      )
    )
    .returning({
      artistShareCents: merchPayoutLedgerEntries.artistShareCents,
      jovieShareCents: merchPayoutLedgerEntries.jovieShareCents,
    });

  if (!reversedLedger) return;

  await db
    .update(merchCards)
    .set({
      purchases: drizzleSql`GREATEST(${merchCards.purchases} - ${order.quantity}, 0)`,
      grossRevenueCents: drizzleSql`GREATEST(${merchCards.grossRevenueCents} - ${order.subtotalCents}, 0)`,
      grossMarginCents: drizzleSql`GREATEST(${merchCards.grossMarginCents} - ${reversedLedger.jovieShareCents}, 0)`,
      artistPayoutAccruedCents: drizzleSql`GREATEST(${merchCards.artistPayoutAccruedCents} - ${reversedLedger.artistShareCents}, 0)`,
      updatedAt: new Date(),
    })
    .where(eq(merchCards.id, order.merchCardId));
  await refreshMerchRank(order.merchCardId);
}

/**
 * A refunded order whose Printful order may already be confirmed. The refund
 * stays; record the problem on the order and alert so it is cancelled at
 * Printful instead of shipping silently.
 */
export async function flagRefundedPrintfulOrder(
  orderId: string,
  printfulOrderId: string
): Promise<void> {
  const error = `Refunded while Printful order ${printfulOrderId} exists; cancel it at Printful`;
  await db
    .update(merchOrders)
    .set({ error, updatedAt: new Date() })
    .where(
      and(eq(merchOrders.id, orderId), eq(merchOrders.status, 'refunded'))
    );
  await captureCriticalError(
    'Refunded merch order has a Printful order',
    new Error(error),
    { route: 'lib/merch/orders', merchOrderId: orderId, printfulOrderId }
  );
}

/** Hold an order that has not reached Printful; never overwrites a later state. */
export async function holdPreSubmitOrder(
  orderId: string,
  error: string
): Promise<void> {
  await db
    .update(merchOrders)
    .set({ status: 'paid_fulfillment_hold', error, updatedAt: new Date() })
    .where(
      and(
        eq(merchOrders.id, orderId),
        inArray(merchOrders.status, PRE_SUBMIT_ORDER_STATUS_LIST)
      )
    );
}
