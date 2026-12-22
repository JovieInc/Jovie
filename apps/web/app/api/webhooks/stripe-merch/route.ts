import type { NextRequest } from 'next/server';
import type Stripe from 'stripe';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import {
  handleMerchChargeRefunded,
  handleMerchCheckoutCompleted,
  handleMerchCheckoutPaymentFailed,
} from '@/lib/merch/orders';
import {
  beginMerchStripeWebhookLedger,
  clearStripeWebhookLease,
  constructVerifiedStripeEvent,
  finalizeStripeWebhookEventRecord,
  markStripeEventReplayProcessed,
  readBoundedStripeWebhookBody,
  runStripeWebhookHandler,
  StripeWebhookBodyTooLargeError,
  shortCircuitStripeEventReplayIfSeen,
  stripeWebhookErrorResponse,
  stripeWebhookReceivedResponse,
} from '@/lib/stripe/webhooks/ingress';
import { resolveMerchWebhookAction } from '@/lib/stripe/webhooks/merch-event-routing';
import {
  isStripeReconciliationRequiredError,
  markStripeEventNeedsReconciliation,
} from '@/lib/stripe/webhooks/reconciliation';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

const ROUTE = '/api/webhooks/stripe-merch';

export async function POST(request: NextRequest) {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET_MERCH;
  if (!webhookSecret) {
    logger.error('STRIPE_WEBHOOK_SECRET_MERCH not configured');
    return stripeWebhookErrorResponse('Webhook not configured', 500);
  }

  let event: Stripe.Event;

  try {
    let body: string;
    try {
      body = await readBoundedStripeWebhookBody(request);
    } catch (error) {
      if (error instanceof StripeWebhookBodyTooLargeError) {
        return stripeWebhookErrorResponse('Payload too large', 413);
      }
      throw error;
    }

    const signature = request.headers.get('stripe-signature');
    if (!signature) {
      return stripeWebhookErrorResponse('No signature', 400);
    }

    try {
      event = constructVerifiedStripeEvent(body, signature, webhookSecret);
    } catch (error) {
      logger.error('Invalid Stripe signature for merch webhook', error);
      return stripeWebhookErrorResponse('Invalid signature', 400);
    }
  } catch (error) {
    logger.error('[merch] Stripe merch webhook ingress failed', { error });
    return stripeWebhookErrorResponse('Internal server error', 500);
  }

  const replayShortCircuit = await shortCircuitStripeEventReplayIfSeen(
    ROUTE,
    event.id
  );
  if (replayShortCircuit) {
    return replayShortCircuit;
  }

  try {
    const ledger = await beginMerchStripeWebhookLedger(event);
    if (ledger.status === 'already_processed') {
      await markStripeEventReplayProcessed(ROUTE, event.id);
      return stripeWebhookReceivedResponse();
    }
    if (ledger.status === 'processing_in_flight') {
      return stripeWebhookErrorResponse('Webhook processing in progress', 503, {
        'Retry-After': '5',
      });
    }

    const { webhookRecordId } = ledger;

    try {
      await runStripeWebhookHandler(ROUTE, async () => {
        const action = resolveMerchWebhookAction(event.type);
        switch (action) {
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
      });

      await finalizeStripeWebhookEventRecord({
        webhookRecordId,
        leaseStartedAt: ledger.leaseStartedAt,
      });
    } catch (processingError) {
      if (isStripeReconciliationRequiredError(processingError)) {
        try {
          await markStripeEventNeedsReconciliation({
            webhookRecordId,
            stripeEventId: event.id,
            eventType: event.type,
            route: ROUTE,
            error: processingError,
          });
          await markStripeEventReplayProcessed(ROUTE, event.id);
          return stripeWebhookReceivedResponse({
            reconciliation: 'needs_reconciliation',
          });
        } catch (captureError) {
          logger.warn('[merch] reconciliation capture failed', {
            eventId: event.id,
            error: captureError,
          });
        }
      }
      await clearStripeWebhookLease(webhookRecordId);
      throw processingError;
    }

    await markStripeEventReplayProcessed(ROUTE, event.id);
    return stripeWebhookReceivedResponse();
  } catch (error) {
    logger.error('[merch] Stripe merch webhook failed', { error });
    await captureCriticalError('Stripe merch webhook failed', error, {
      route: ROUTE,
      eventType: event.type,
      eventId: event.id,
    });
    return stripeWebhookErrorResponse('Internal server error', 500);
  }
}
