import 'server-only';

import crypto from 'node:crypto';
import { and, asc, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import type Stripe from 'stripe';
import { kickQueue } from '@/lib/cron/kick-queue';
import { db } from '@/lib/db';
import {
  type MerchCard,
  type MerchOrder,
  merchCards,
  merchFulfillmentJobs,
  merchOrders,
  merchPayoutLedgerEntries,
} from '@/lib/db/schema/merch';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { publicEnv } from '@/lib/env-public';
import {
  confirmOrder,
  createDraftOrder,
  isPrintfulConfigured,
} from '@/lib/printful/client';
import {
  RELEASE_GMV_ATTRIBUTION_METADATA_KEY,
  resolveReleaseWorkflowRunIdForMerchCard,
} from '@/lib/release-to-revenue/gmv-attribution';
import { stripe } from '@/lib/stripe/client';
import {
  getStripeConnectReadiness,
  isStripeConnectChargesReady,
} from '@/lib/stripe/connect-readiness';
import { SOLD_BY_JOVIE } from '@/lib/stripe/seller';
import { StripeReconciliationRequiredError } from '@/lib/stripe/webhooks/reconciliation';
import { logger } from '@/lib/utils/logger';
import {
  isPriorMerchSaleStatus,
  notifyFirstMerchSaleBestEffort,
} from './first-sale-text';
import {
  DRAFTABLE_ORDER_STATUS_LIST,
  flagRefundedPrintfulOrder,
  holdPreSubmitOrder,
  MERCH_FULFILLMENT_LEASE_MS,
  MerchOrderNotFulfillableError,
  PAYABLE_ORDER_STATUS_LIST,
  PRE_SUBMIT_ORDER_STATUS_LIST,
  reverseMerchOrderLedger,
  SUBMITTED_ORDER_STATUSES,
} from './order-state';
import {
  estimateStripeFeeCents,
  MERCH_DEFAULT_REFUND_RESERVE_CENTS,
} from './pricing';
import { buildPrintfulOrderInput } from './printful-order-input';
import {
  assertMerchCardCheckoutSellable,
  assertMerchOrderSellable,
  getMerchCardSellability,
  getMerchOrderSellability,
} from './safety';
import { refreshMerchRank, resolveVariantId } from './service';
import {
  stripeSessionToShippingAddress,
  validateShippingAddress,
} from './shipping-address';
import type { MerchCheckoutInput, MerchCheckoutSessionResult } from './types';

export { handleMerchChargeRefunded } from './order-refunds';

const MAX_FULFILLMENT_ATTEMPTS = 5;

// Async payment methods (e.g. ACH) reach checkout.session.completed while the
// session is still unpaid. Only settled sessions may be fulfilled (JOV-12769).
const FULFILLABLE_PAYMENT_STATUSES: ReadonlySet<
  Stripe.Checkout.Session['payment_status']
> = new Set(['paid', 'no_payment_required']);

function merchBaseUrl(): string {
  return publicEnv.NEXT_PUBLIC_PROFILE_URL || 'https://jov.ie';
}

async function getOrderWithCard(orderId: string): Promise<{
  readonly order: MerchOrder;
  readonly card: MerchCard;
} | null> {
  const [row] = await db
    .select({ order: merchOrders, card: merchCards })
    .from(merchOrders)
    .innerJoin(merchCards, eq(merchCards.id, merchOrders.merchCardId))
    .where(eq(merchOrders.id, orderId))
    .limit(1);

  return row ?? null;
}

export async function createMerchCheckoutSession(
  input: MerchCheckoutInput
): Promise<MerchCheckoutSessionResult> {
  const [row] = await db
    .select({ card: merchCards, profile: creatorProfiles })
    .from(merchCards)
    .innerJoin(
      creatorProfiles,
      eq(creatorProfiles.id, merchCards.creatorProfileId)
    )
    .where(
      and(eq(merchCards.id, input.merchCardId), eq(merchCards.status, 'live'))
    )
    .limit(1);

  if (!row) {
    throw new Error('Merch item is not available');
  }
  assertMerchCardCheckoutSellable(row.card);

  // Fail closed: never open a checkout session unless the creator's Stripe
  // Connect account can accept charges right now.
  const connectReadiness = row.profile.stripeAccountId
    ? await getStripeConnectReadiness(row.profile.stripeAccountId)
    : null;
  if (!isStripeConnectChargesReady(connectReadiness)) {
    throw new Error('connect-not-ready');
  }

  const variantId = resolveVariantId(
    row.card.printful.variantMap,
    input.variantKey
  );
  if (!variantId) {
    throw new Error('Selected merch variant is not available');
  }

  const quantity = Math.min(Math.max(input.quantity, 1), 5);
  const subtotalCents = row.card.retailPriceCents * quantity;
  const shippingCents = row.card.estimatedShippingCostCents;
  const totalCents = subtotalCents + shippingCents;
  const stripeFeeEstimateCents = estimateStripeFeeCents(totalCents);
  const printfulProductCostCents =
    row.card.estimatedPrintfulProductCostCents * quantity;
  const printfulShippingCostCents = row.card.estimatedShippingCostCents;
  const refundReserveCents = MERCH_DEFAULT_REFUND_RESERVE_CENTS;
  const netProfitEstimateCents = Math.max(
    0,
    subtotalCents -
      printfulProductCostCents -
      stripeFeeEstimateCents -
      refundReserveCents
  );
  const artistPayoutEstimateCents = Math.floor(
    (netProfitEstimateCents * row.card.artistRoyaltyRateBps) / 10_000
  );
  const jovieShareEstimateCents =
    netProfitEstimateCents - artistPayoutEstimateCents;
  assertMerchOrderSellable({
    quantity,
    subtotalCents,
    printfulProductCostCents,
    stripeFeeEstimateCents,
    refundReserveCents,
    artistPayoutEstimateCents,
    jovieShareEstimateCents,
  });
  const printfulExternalId = `jovie_merch_${crypto.randomUUID()}`;
  const releaseWorkflowRunId = await resolveReleaseWorkflowRunIdForMerchCard(
    row.card.id,
    row.card.creatorProfileId
  );

  const [order] = await db
    .insert(merchOrders)
    .values({
      creatorProfileId: row.card.creatorProfileId,
      merchCardId: row.card.id,
      status: 'checkout_created',
      printfulExternalId,
      selectedVariantId: variantId,
      selectedVariantKey: input.variantKey,
      quantity,
      currency: 'USD',
      subtotalCents,
      shippingCents,
      taxCents: 0,
      totalCents,
      stripeFeeEstimateCents,
      printfulProductCostCents,
      printfulShippingCostCents,
      refundReserveCents,
      artistPayoutEstimateCents,
      jovieShareEstimateCents,
      metadata: {
        source: 'merch_checkout',
        handle: input.handle,
        ...(releaseWorkflowRunId
          ? { [RELEASE_GMV_ATTRIBUTION_METADATA_KEY]: releaseWorkflowRunId }
          : {}),
      },
    })
    .returning();

  const baseUrl = merchBaseUrl();
  const handle = row.profile.usernameNormalized || input.handle;
  const session = await stripe.checkout.sessions.create({
    ...SOLD_BY_JOVIE,
    mode: 'payment',
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: {
            name: row.card.title,
            description: row.card.description,
            images: row.card.primaryImageUrl ? [row.card.primaryImageUrl] : [],
          },
          unit_amount: row.card.retailPriceCents,
        },
        quantity,
      },
    ],
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          fixed_amount: { amount: shippingCents, currency: 'usd' },
          display_name: 'Standard shipping',
        },
      },
    ],
    shipping_address_collection: {
      allowed_countries: ['US'],
    },
    billing_address_collection: 'required',
    phone_number_collection: { enabled: true },
    metadata: {
      source: 'merch_checkout',
      merch_order_id: order.id,
      merch_card_id: row.card.id,
      profile_id: row.card.creatorProfileId,
      variant_key: input.variantKey,
      quantity: String(quantity),
    },
    payment_intent_data: {
      metadata: {
        source: 'merch_checkout',
        merch_order_id: order.id,
        merch_card_id: row.card.id,
        profile_id: row.card.creatorProfileId,
        variant_key: input.variantKey,
        quantity: String(quantity),
      },
    },
    success_url: `${baseUrl}/${handle}/merch/${row.card.id}?success=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/${handle}/merch/${row.card.id}?cancelled=1`,
  });

  if (!session.url) {
    throw new Error('Stripe did not return a checkout URL');
  }

  await db
    .update(merchOrders)
    .set({ stripeCheckoutSessionId: session.id, updatedAt: new Date() })
    .where(eq(merchOrders.id, order.id));

  await db
    .update(merchCards)
    .set({
      addToCarts: drizzleSql`${merchCards.addToCarts} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(merchCards.id, row.card.id));

  return { url: session.url, sessionId: session.id, orderId: order.id };
}

export async function handleMerchCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<void> {
  const orderId = session.metadata?.merch_order_id;
  if (!orderId) {
    logger.warn('[merch] Stripe checkout completed without merch_order_id', {
      sessionId: session.id,
    });
    return;
  }

  const existing = await getOrderWithCard(orderId);
  if (!existing) {
    if (session.payment_status === 'paid') {
      // A buyer paid for an order we cannot find. Never ack and forget it:
      // the webhook route durably marks the event needs_reconciliation first.
      throw new StripeReconciliationRequiredError(
        'merch_order_not_found',
        `Paid merch checkout for unknown order ${orderId}`,
        {
          merchOrderId: orderId,
          checkoutSessionId: session.id,
          customerId:
            typeof session.customer === 'string'
              ? session.customer
              : (session.customer?.id ?? null),
          amountTotal: session.amount_total ?? null,
        }
      );
    }
    logger.warn('[merch] Stripe checkout completed for unknown order', {
      orderId,
      sessionId: session.id,
    });
    return;
  }

  if (!FULFILLABLE_PAYMENT_STATUSES.has(session.payment_status)) {
    // Wait for checkout.session.async_payment_succeeded; fulfilling an unpaid
    // session would ship goods for money not captured (JOV-12769).
    logger.warn(
      '[merch] Checkout session is not paid yet; waiting for async settlement',
      {
        orderId,
        sessionId: session.id,
        paymentStatus: session.payment_status,
      }
    );
    return;
  }

  if (
    existing.order.status !== 'checkout_created' &&
    existing.order.status !== 'paid'
  ) {
    if (existing.order.status === 'refunded') {
      // A redelivery after a crash may find the ledger row it wrote before the
      // refund landed; the refund already reversed whatever existed then.
      await reverseMerchOrderLedger(existing.order);
      return;
    }
    if (isPriorMerchSaleStatus(existing.order.status)) {
      await notifyFirstMerchSaleBestEffort({
        creatorProfileId: existing.order.creatorProfileId,
        merchOrderId: existing.order.id,
      });
    }
    return;
  }

  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);
  const shippingAddress = stripeSessionToShippingAddress(session);
  const buyerEmail =
    session.customer_details?.email ?? session.customer_email ?? null;
  const buyerName =
    session.customer_details?.name ?? shippingAddress?.name ?? null;
  const paidAt = new Date();
  const cardSellability = getMerchCardSellability(existing.card);
  const orderSellability = getMerchOrderSellability(existing.order);
  const safetyReasons = [
    ...cardSellability.reasons,
    ...orderSellability.reasons,
  ];

  if (safetyReasons.length > 0) {
    await db
      .update(merchOrders)
      .set({
        status: 'paid_fulfillment_hold',
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        buyerEmail,
        buyerName,
        shippingAddress,
        paidAt,
        error: `Merch order safety hold: ${safetyReasons.join(' ')}`,
        updatedAt: paidAt,
      })
      .where(
        and(
          eq(merchOrders.id, orderId),
          inArray(merchOrders.status, PAYABLE_ORDER_STATUS_LIST)
        )
      );
    logger.error('[merch] Paid order held by merch safety guard', {
      orderId,
      merchCardId: existing.card.id,
      reasons: safetyReasons,
    });
    await notifyFirstMerchSaleBestEffort({
      creatorProfileId: existing.order.creatorProfileId,
      merchOrderId: existing.order.id,
    });
    return;
  }

  const [ledgerEntry] = await db
    .insert(merchPayoutLedgerEntries)
    .values({
      creatorProfileId: existing.order.creatorProfileId,
      merchOrderId: existing.order.id,
      merchCardId: existing.order.merchCardId,
      grossSaleCents: existing.order.subtotalCents,
      taxCollectedCents: existing.order.taxCents,
      shippingCollectedCents: existing.order.shippingCents,
      stripeFeeEstimateCents: existing.order.stripeFeeEstimateCents,
      printfulProductCostCents: existing.order.printfulProductCostCents,
      printfulShippingCostCents: existing.order.printfulShippingCostCents,
      refundReserveCents: existing.order.refundReserveCents,
      netProfitEstimateCents:
        existing.order.artistPayoutEstimateCents +
        existing.order.jovieShareEstimateCents,
      artistShareCents: existing.order.artistPayoutEstimateCents,
      jovieShareCents: existing.order.jovieShareEstimateCents,
      payoutStatus: 'held_for_refund_window',
      metadata: { source: 'stripe_checkout_completed', sessionId: session.id },
    })
    .onConflictDoNothing({ target: merchPayoutLedgerEntries.merchOrderId })
    .returning({ id: merchPayoutLedgerEntries.id });

  if (ledgerEntry) {
    await db
      .update(merchCards)
      .set({
        purchases: drizzleSql`${merchCards.purchases} + ${existing.order.quantity}`,
        grossRevenueCents: drizzleSql`${merchCards.grossRevenueCents} + ${existing.order.subtotalCents}`,
        grossMarginCents: drizzleSql`${merchCards.grossMarginCents} + ${existing.order.jovieShareEstimateCents}`,
        artistPayoutAccruedCents: drizzleSql`${merchCards.artistPayoutAccruedCents} + ${existing.order.artistPayoutEstimateCents}`,
        updatedAt: paidAt,
      })
      .where(eq(merchCards.id, existing.order.merchCardId));

    await refreshMerchRank(existing.order.merchCardId);
  }

  // Guarded: a refund handled concurrently (leases are per event) must win.
  const [paidOrder] = await db
    .update(merchOrders)
    .set({
      status: 'paid',
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId: paymentIntentId,
      buyerEmail,
      buyerName,
      shippingAddress,
      paidAt,
      updatedAt: paidAt,
    })
    .where(
      and(
        eq(merchOrders.id, orderId),
        inArray(merchOrders.status, PAYABLE_ORDER_STATUS_LIST)
      )
    )
    .returning({ id: merchOrders.id });

  if (!paidOrder) {
    const current = await getOrderWithCard(orderId);
    if (current?.order.status === 'refunded') {
      // The refund may have found no ledger row to reverse before ours landed.
      await reverseMerchOrderLedger(current.order);
    }
    logger.warn('[merch] Order changed before it was marked paid', {
      orderId,
      status: current?.order.status ?? null,
    });
    return;
  }

  // Queue fulfillment only once the order is `paid` with its shipping address,
  // so a worker never sees a half-written order if an earlier step threw.
  await db
    .insert(merchFulfillmentJobs)
    .values({ merchOrderId: orderId, status: 'queued' })
    .onConflictDoNothing({ target: merchFulfillmentJobs.merchOrderId });

  kickQueue('merch');

  await notifyFirstMerchSaleBestEffort({
    creatorProfileId: existing.order.creatorProfileId,
    merchOrderId: existing.order.id,
  });
}

export async function handleMerchCheckoutPaymentFailed(
  session: Stripe.Checkout.Session
): Promise<void> {
  const orderId = session.metadata?.merch_order_id;
  if (!orderId) return;

  const existing = await getOrderWithCard(orderId);
  if (!existing || existing.order.status !== 'checkout_created') return;

  await db
    .update(merchOrders)
    .set({
      status: 'failed',
      stripeCheckoutSessionId: session.id,
      error: `Async payment failed for checkout session ${session.id}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(merchOrders.id, orderId),
        eq(merchOrders.status, 'checkout_created')
      )
    );
  logger.warn('[merch] Async payment failed for merch checkout', {
    orderId,
    sessionId: session.id,
  });
}

export async function fulfillMerchOrder(orderId: string): Promise<void> {
  const row = await getOrderWithCard(orderId);
  if (!row) throw new Error('Merch order not found');

  const retryableStatuses: ReadonlySet<MerchOrder['status']> = new Set([
    'paid',
    'paid_fulfillment_hold',
    'paid_fulfillment_failed',
    'printful_draft_created',
  ]);
  if (!retryableStatuses.has(row.order.status)) {
    // A repeat run (e.g. a reclaimed job) after submission has nothing to do.
    if (SUBMITTED_ORDER_STATUSES.has(row.order.status)) return;
    if (row.order.status === 'checkout_created') {
      await db
        .update(merchOrders)
        .set({
          status: 'paid_fulfillment_hold',
          error: `Order status ${row.order.status} is not fulfillment-ready`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(merchOrders.id, orderId),
            eq(merchOrders.status, 'checkout_created')
          )
        );
      throw new Error(`Merch order ${orderId} is not fulfillment-ready`);
    }
    if (row.order.status === 'refunded' && row.order.printfulOrderId) {
      await flagRefundedPrintfulOrder(orderId, row.order.printfulOrderId);
    }
    throw new MerchOrderNotFulfillableError(orderId, row.order.status);
  }

  try {
    assertMerchCardCheckoutSellable(row.card);
    assertMerchOrderSellable(row.order);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await holdPreSubmitOrder(orderId, message);
    throw error;
  }

  if (!isPrintfulConfigured()) {
    await holdPreSubmitOrder(orderId, 'Printful is not configured');
    throw new Error('Printful is not configured');
  }

  if (!validateShippingAddress(row.order.shippingAddress)) {
    await holdPreSubmitOrder(
      orderId,
      'Order is missing a complete shipping address'
    );
    throw new Error('Order is missing a complete shipping address');
  }

  const resumableDraftId =
    row.order.status === 'printful_draft_created'
      ? row.order.printfulOrderId
      : null;
  if (row.order.status === 'printful_draft_created' && !resumableDraftId) {
    // A draft state without a supplier order id cannot be resumed; refuse to
    // create a duplicate draft and surface the invariant instead (JOV-12770).
    throw new Error(
      `Merch order ${orderId} is in printful_draft_created without a Printful order id`
    );
  }

  // Printful order ids arrive as numbers from the API but are stored as text.
  const draft: {
    readonly id: string | number;
    readonly status?: string | null;
  } = resumableDraftId
    ? { id: resumableDraftId, status: row.order.printfulStatus }
    : await createDraftOrder(
        buildPrintfulOrderInput({
          order: row.order,
          card: row.card,
          fulfillment: {
            shippingAddress: row.order.shippingAddress,
            buyerEmail: row.order.buyerEmail,
            buyerName: row.order.buyerName,
          },
        })
      );

  if (!resumableDraftId) {
    // Guarded: a refund (or another worker) may have moved the order while the
    // draft was created. An unconfirmed Printful draft never ships.
    const [recorded] = await db
      .update(merchOrders)
      .set({
        status: 'printful_draft_created',
        printfulOrderId: String(draft.id),
        printfulStatus: draft.status ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(merchOrders.id, orderId),
          inArray(merchOrders.status, DRAFTABLE_ORDER_STATUS_LIST)
        )
      )
      .returning({ id: merchOrders.id });
    if (!recorded) {
      throw new Error(
        `Merch order ${orderId} changed while Printful draft ${draft.id} was created; draft left unconfirmed`
      );
    }
  } else {
    // Re-check right before confirming: a refund recorded since the read wins.
    const [stillDraft] = await db
      .update(merchOrders)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(merchOrders.id, orderId),
          eq(merchOrders.status, 'printful_draft_created'),
          eq(merchOrders.printfulOrderId, String(draft.id))
        )
      )
      .returning({ id: merchOrders.id });
    if (!stillDraft) {
      throw new Error(
        `Merch order ${orderId} changed before Printful draft ${draft.id} was confirmed`
      );
    }
  }

  const confirmed = await confirmOrder(draft.id);
  const [submitted] = await db
    .update(merchOrders)
    .set({
      status: 'submitted_to_printful',
      printfulOrderId: String(confirmed.id),
      printfulStatus: confirmed.status ?? null,
      updatedAt: new Date(),
      fulfilledAt: new Date(),
    })
    .where(
      and(
        eq(merchOrders.id, orderId),
        eq(merchOrders.status, 'printful_draft_created')
      )
    )
    .returning({ id: merchOrders.id });

  if (!submitted) {
    // The refund landed during the confirm call: keep it, and alert.
    const current = await getOrderWithCard(orderId);
    if (current?.order.status === 'refunded') {
      await flagRefundedPrintfulOrder(orderId, String(confirmed.id));
    }
  }
}

export async function processMerchFulfillmentJobs(limit = 5): Promise<{
  readonly processed: number;
  readonly succeeded: number;
  readonly failed: number;
}> {
  const now = new Date();
  const leaseExpiredBefore = new Date(
    now.getTime() - MERCH_FULFILLMENT_LEASE_MS
  );
  const lockToken = `process-merch-fulfillment:${crypto.randomUUID()}`;
  const claimable = drizzleSql`((${merchFulfillmentJobs.status} IN ('queued', 'failed') AND ${merchFulfillmentJobs.nextRunAt} <= ${now}) OR (${merchFulfillmentJobs.status} = 'running' AND ${merchFulfillmentJobs.lockedAt} < ${leaseExpiredBefore}))`;
  const claimableJobs = db
    .select({ id: merchFulfillmentJobs.id })
    .from(merchFulfillmentJobs)
    .where(claimable)
    .orderBy(asc(merchFulfillmentJobs.nextRunAt))
    .limit(limit);

  const jobs = await db
    .update(merchFulfillmentJobs)
    .set({
      status: 'running',
      attempts: drizzleSql`${merchFulfillmentJobs.attempts} + 1`,
      lockedAt: now,
      lockedBy: lockToken,
      updatedAt: now,
    })
    .where(and(inArray(merchFulfillmentJobs.id, claimableJobs), claimable))
    .returning();

  let succeeded = 0;
  let failed = 0;

  for (const job of jobs) {
    const attempts = job.attempts;
    // Fencing: a run whose lease was reclaimed no longer owns the job.
    const ownsJob = and(
      eq(merchFulfillmentJobs.id, job.id),
      eq(merchFulfillmentJobs.status, 'running'),
      eq(merchFulfillmentJobs.lockedBy, lockToken)
    );

    try {
      await fulfillMerchOrder(job.merchOrderId);
      await db
        .update(merchFulfillmentJobs)
        .set({
          status: 'succeeded',
          completedAt: new Date(),
          updatedAt: new Date(),
          lastError: null,
        })
        .where(ownsJob);
      succeeded++;
    } catch (error) {
      const lastError =
        error instanceof Error ? error.message : 'Unknown error';
      if (error instanceof MerchOrderNotFulfillableError) {
        // Terminal order (refunded, cancelled, failed): close the job, never
        // touch the order.
        await db
          .update(merchFulfillmentJobs)
          .set({ status: 'blocked', lastError, updatedAt: new Date() })
          .where(ownsJob);
        failed++;
        continue;
      }
      const blocked = attempts >= MAX_FULFILLMENT_ATTEMPTS;
      const [owned] = await db
        .update(merchFulfillmentJobs)
        .set({
          status: blocked ? 'blocked' : 'failed',
          attempts,
          nextRunAt: new Date(Date.now() + attempts * 15 * 60_000),
          lastError,
          updatedAt: new Date(),
        })
        .where(ownsJob)
        .returning({ id: merchFulfillmentJobs.id });
      if (owned) {
        await db
          .update(merchOrders)
          .set({
            status: blocked
              ? 'paid_fulfillment_failed'
              : 'paid_fulfillment_hold',
            error: lastError,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(merchOrders.id, job.merchOrderId),
              // Only orders not yet at Printful: a draft stays resumable
              // (JOV-12770) and a refund or submission is never overwritten.
              inArray(merchOrders.status, PRE_SUBMIT_ORDER_STATUS_LIST)
            )
          );
      }
      failed++;
    }
  }

  return { processed: jobs.length, succeeded, failed };
}

function resolvePrintfulOrderEventStatus(params: {
  readonly eventType?: string;
  readonly orderStatus?: string;
}): MerchOrder['status'] {
  switch (params.eventType) {
    case 'shipment_sent':
      return 'shipped';
    case 'shipment_delivered':
      return 'delivered';
    case 'order_canceled':
      return 'cancelled';
    default:
      return params.orderStatus === 'failed' ? 'failed' : 'fulfilling';
  }
}

export async function handlePrintfulOrderEvent(
  payload: unknown
): Promise<void> {
  const event = payload as {
    type?: string;
    data?: {
      order?: { id?: number; external_id?: string | null; status?: string };
    };
  };
  const orderPayload = event.data?.order;
  if (!orderPayload?.id && !orderPayload?.external_id) return;

  const status = resolvePrintfulOrderEventStatus({
    eventType: event.type,
    orderStatus: orderPayload.status,
  });

  const conditions = orderPayload.external_id
    ? eq(merchOrders.printfulExternalId, orderPayload.external_id)
    : eq(merchOrders.printfulOrderId, String(orderPayload.id));

  const nextValues = {
    status,
    printfulStatus: orderPayload.status ?? null,
    updatedAt: new Date(),
    ...(orderPayload.id ? { printfulOrderId: String(orderPayload.id) } : {}),
    ...(status === 'shipped' ? { shippedAt: new Date() } : {}),
    ...(status === 'delivered' ? { deliveredAt: new Date() } : {}),
  };

  await db.update(merchOrders).set(nextValues).where(conditions);
}
