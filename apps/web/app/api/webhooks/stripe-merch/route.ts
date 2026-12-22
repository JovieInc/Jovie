import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  handleMerchChargeRefunded,
  handleMerchCheckoutCompleted,
  handleMerchCheckoutPaymentFailed,
} from '@/lib/merch/orders';
import { stripe } from '@/lib/stripe/client';
import {
  markStripeEventFinished,
  readStripeWebhookBody,
  repeatedStripeEventResponse,
  runStripeWebhookHandler,
  StripeWebhookTimeoutError,
  stripeWebhookTooLargeResponse,
} from '@/lib/stripe/webhooks/ingress';
import {
  MERCH_STALE_PROCESSING_CLAIM_MS,
  resolveMerchWebhookAction,
} from '@/lib/stripe/webhooks/merch-event-routing';
import {
  isStripeReconciliationRequiredError,
  markStripeEventNeedsReconciliation,
  reconciledAtOnSuccess,
  reconciledStatusOnSuccess,
} from '@/lib/stripe/webhooks/reconciliation';
import {
  getStripeObjectId,
  stripeTimestampToDate,
} from '@/lib/stripe/webhooks/utils';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

async function claimStripeWebhookEvent(params: {
  readonly eventId: string;
  readonly webhookRecordId: string;
}): Promise<boolean> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - MERCH_STALE_PROCESSING_CLAIM_MS);
  const [claimed] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: now })
      .where(
        and(
          eq(stripeWebhookEvents.id, params.webhookRecordId),
          eq(stripeWebhookEvents.stripeEventId, params.eventId),
          isNull(stripeWebhookEvents.processedAt),
          drizzleSql`(${stripeWebhookEvents.processingStartedAt} IS NULL OR ${stripeWebhookEvents.processingStartedAt} < ${staleBefore})`
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  return Boolean(claimed);
}

async function clearStripeWebhookClaim(webhookRecordId: string): Promise<void> {
  await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: null })
      .where(
        and(
          eq(stripeWebhookEvents.id, webhookRecordId),
          isNull(stripeWebhookEvents.processedAt)
        )
      )
  );
}

async function handleMerchEvent(event: Stripe.Event): Promise<void> {
  switch (resolveMerchWebhookAction(event.type)) {
    case 'checkout_completed':
      await handleMerchCheckoutCompleted(
        event.data.object as Stripe.Checkout.Session
      );
      break;
    case 'payment_failed':
      await handleMerchCheckoutPaymentFailed(
        event.data.object as Stripe.Checkout.Session
      );
      break;
    case 'charge_refunded':
      await handleMerchChargeRefunded(event.data.object as Stripe.Charge);
      break;
    default:
      logger.info(`[merch] Unhandled Stripe merch event: ${event.type}`);
  }
}

export async function POST(request: NextRequest) {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET_MERCH;
  if (!webhookSecret) {
    logger.error('STRIPE_WEBHOOK_SECRET_MERCH not configured');
    return NextResponse.json(
      { error: 'Webhook not configured' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const body = await readStripeWebhookBody(request);
  if (body === null) return stripeWebhookTooLargeResponse();
  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json(
      { error: 'No signature' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (error) {
    logger.error('Invalid Stripe signature for merch webhook', error);
    return NextResponse.json(
      { error: 'Invalid signature' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const repeated = await repeatedStripeEventResponse(
      '/api/webhooks/stripe-merch',
      event.id
    );
    if (repeated) return repeated;

    const [insertedRecord] = await withSystemIngestionSession(tx =>
      tx
        .insert(stripeWebhookEvents)
        .values({
          stripeEventId: event.id,
          type: event.type,
          stripeObjectId: getStripeObjectId(event),
          stripeCreatedAt: stripeTimestampToDate(event.created),
          payload: event as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing()
        .returning({ id: stripeWebhookEvents.id })
    );

    let webhookRecordId: string;
    if (insertedRecord) {
      webhookRecordId = insertedRecord.id;
    } else {
      const [existingEvent] = await withSystemIngestionSession(tx =>
        tx
          .select({
            id: stripeWebhookEvents.id,
            processedAt: stripeWebhookEvents.processedAt,
          })
          .from(stripeWebhookEvents)
          .where(eq(stripeWebhookEvents.stripeEventId, event.id))
          .limit(1)
      );

      if (!existingEvent) {
        throw new Error(
          'Stripe merch webhook record disappeared after conflict'
        );
      }
      if (existingEvent.processedAt) {
        await markStripeEventFinished('/api/webhooks/stripe-merch', event.id);
        return NextResponse.json(
          { received: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      webhookRecordId = existingEvent.id;
    }

    const claimAcquired = await claimStripeWebhookEvent({
      eventId: event.id,
      webhookRecordId,
    });
    if (!claimAcquired) {
      // Another worker holds the lease and has not finished. A 200 here makes
      // Stripe stop retrying, which leaves the row unprocessed if that worker
      // dies. Stay retryable until processed_at is set.
      return NextResponse.json(
        { error: 'Webhook processing in progress' },
        {
          status: 503,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': '5' },
        }
      );
    }

    try {
      await runStripeWebhookHandler('/api/webhooks/stripe-merch', () =>
        handleMerchEvent(event)
      );

      const processedAt = new Date();
      await withSystemIngestionSession(tx =>
        tx
          .update(stripeWebhookEvents)
          .set({
            processedAt,
            processingStartedAt: null,
            reconciliationStatus: reconciledStatusOnSuccess,
            reconciledAt: reconciledAtOnSuccess(processedAt),
          })
          .where(eq(stripeWebhookEvents.id, webhookRecordId))
      );
    } catch (processingError) {
      // Paid but unattributable: acknowledge only after the durable
      // needs_reconciliation marker is written; otherwise 5xx so Stripe retries.
      if (isStripeReconciliationRequiredError(processingError)) {
        try {
          await markStripeEventNeedsReconciliation({
            webhookRecordId,
            stripeEventId: event.id,
            eventType: event.type,
            route: '/api/webhooks/stripe-merch',
            error: processingError,
          });
          return NextResponse.json(
            { received: true, reconciliation: 'needs_reconciliation' },
            { headers: NO_STORE_HEADERS }
          );
        } catch (captureError) {
          logger.warn('[merch] reconciliation capture failed', {
            eventId: event.id,
            error: captureError,
          });
        }
      }
      // A timed-out handler may still be running, so its claim must expire.
      if (!(processingError instanceof StripeWebhookTimeoutError)) {
        await clearStripeWebhookClaim(webhookRecordId);
      }
      throw processingError;
    }

    await markStripeEventFinished('/api/webhooks/stripe-merch', event.id);
    return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    logger.error('[merch] Stripe merch webhook failed', { error });
    await captureCriticalError('Stripe merch webhook failed', error, {
      route: '/api/webhooks/stripe-merch',
      eventType: event.type,
      eventId: event.id,
    });
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
