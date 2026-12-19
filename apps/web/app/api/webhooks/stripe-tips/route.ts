/**
 * Stripe Tips Webhook Handler
 *
 * Handles Stripe events for fan tips (the standalone tips checkout, separate
 * from Stripe Connect onboarding which lives in `./stripe-connect`).
 *
 * Auth: signature verified via STRIPE_WEBHOOK_SECRET_TIPS using
 * `stripe.webhooks.constructEvent`. Missing/invalid signature → 400.
 * Unset STRIPE_WEBHOOK_SECRET_TIPS → 500 so Stripe keeps retrying until the
 * secret is configured; acknowledging would drop paid tips.
 *
 * Events handled:
 * - `checkout.session.completed` → create a tips row, fire post-processing
 *   (audience upsert + thank-you email via processTipCompleted)
 * - `charge.refunded` → mark the matching tip row `status: 'refunded'`
 * - All other event types → logged and acknowledged with 200
 *
 * Idempotency: tips are inserted with `onConflictDoNothing` keyed on
 * `paymentIntentId`, so duplicate Stripe deliveries are no-ops. Post-processing
 * only runs when a row is actually inserted.
 *
 * Failure mode: a paid tip with no creator metadata or no matching profile is
 * acknowledged only after it is stored as a needs_reconciliation row in
 * stripe_webhook_events (and alerted). If that write fails → 500, Stripe
 * retries.
 */

import { eq } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import type Stripe from 'stripe';
import { db } from '@/lib/db';
import { tips } from '@/lib/db/schema/analytics';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import { processTipCompleted } from '@/lib/services/tips/process-tip-completed';
import {
  beginStripeWebhookLedger,
  constructVerifiedStripeEvent,
  finalizeStripeWebhookEventRecord,
  markStripeEventReplayProcessed,
  readBoundedStripeWebhookBody,
  releaseStripeWebhookLease,
  runStripeWebhookHandler,
  StripeWebhookBodyTooLargeError,
  shortCircuitStripeEventReplayIfSeen,
  stripeWebhookErrorResponse,
  stripeWebhookReceivedResponse,
} from '@/lib/stripe/webhooks/ingress';
import {
  isStripeReconciliationRequiredError,
  markStripeEventNeedsReconciliation,
  StripeReconciliationRequiredError,
} from '@/lib/stripe/webhooks/reconciliation';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

const ROUTE = '/api/webhooks/stripe-tips';

export async function POST(req: NextRequest) {
  try {
    const webhookSecret = env.STRIPE_WEBHOOK_SECRET_TIPS;
    if (!webhookSecret) {
      await captureCriticalError(
        'STRIPE_WEBHOOK_SECRET_TIPS is not configured',
        new Error('Missing STRIPE_WEBHOOK_SECRET_TIPS environment variable'),
        { route: ROUTE }
      );
      return stripeWebhookErrorResponse('Webhook not configured', 500);
    }

    let body: string;
    try {
      body = await readBoundedStripeWebhookBody(req);
    } catch (error) {
      if (error instanceof StripeWebhookBodyTooLargeError) {
        return stripeWebhookErrorResponse('Payload too large', 413);
      }
      throw error;
    }

    const signature = req.headers.get('stripe-signature');

    if (!signature) {
      return stripeWebhookErrorResponse('No signature', 400);
    }

    let event: Stripe.Event;

    try {
      event = constructVerifiedStripeEvent(body, signature, webhookSecret);
    } catch (err) {
      logger.error('Invalid Stripe signature for tip webhook', err);
      return stripeWebhookErrorResponse('Invalid signature', 400);
    }

    const replayShortCircuit = await shortCircuitStripeEventReplayIfSeen(
      event.id
    );
    if (replayShortCircuit) {
      return replayShortCircuit;
    }

    const ledger = await beginStripeWebhookLedger(event);
    if (ledger.status === 'already_processed') {
      await markStripeEventReplayProcessed(event.id);
      return stripeWebhookReceivedResponse();
    }
    if (ledger.status === 'processing_in_flight') {
      return stripeWebhookErrorResponse('Webhook processing in progress', 503, {
        'Retry-After': '5',
      });
    }

    const { webhookRecordId, leaseStartedAt } = ledger;

    try {
      await runStripeWebhookHandler(ROUTE, async () => {
        switch (event.type) {
          case 'checkout.session.completed': {
            await handleCheckoutCompleted(
              event.data.object as Stripe.Checkout.Session
            );
            break;
          }
          case 'charge.refunded': {
            await handleChargeRefunded(event.data.object as Stripe.Charge);
            break;
          }
          default: {
            logger.info(`Unhandled tip webhook event type: ${event.type}`);
          }
        }
      });

      await finalizeStripeWebhookEventRecord({
        webhookRecordId,
        leaseStartedAt,
      });
    } catch (error) {
      if (isStripeReconciliationRequiredError(error)) {
        try {
          await markStripeEventNeedsReconciliation({
            webhookRecordId,
            stripeEventId: event.id,
            eventType: event.type,
            route: ROUTE,
            error,
            leaseStartedAt,
          });
          await markStripeEventReplayProcessed(event.id);
          return stripeWebhookReceivedResponse({
            reconciliation: 'needs_reconciliation',
          });
        } catch (captureError) {
          logger.warn('Tip webhook reconciliation capture failed', {
            eventId: event.id,
            error: captureError,
          });
        }
      }
      await releaseStripeWebhookLease({ webhookRecordId, leaseStartedAt });
      throw error;
    }

    await markStripeEventReplayProcessed(event.id);
    return stripeWebhookReceivedResponse();
  } catch (error) {
    logger.error('Tip webhook error:', error);
    await captureCriticalError('Tip webhook error', error, {
      route: ROUTE,
    });
    return stripeWebhookErrorResponse('Internal server error', 500);
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  const handle = session.metadata?.handle;
  const profileId = session.metadata?.profile_id;
  const platformFeeCents = session.metadata?.platform_fee_cents
    ? Number.parseInt(session.metadata.platform_fee_cents, 10)
    : null;

  if (!handle && !profileId) {
    // No creator identifier in metadata, so the tip cannot be attributed and a
    // retry will not change that. Capture it durably for reconciliation.
    const rawEmail = session.customer_details?.email ?? session.customer_email;
    throw new StripeReconciliationRequiredError(
      'tip_unattributed',
      'Tip checkout completed without handle or profile_id metadata',
      {
        checkoutSessionId: session.id,
        amountTotal: session.amount_total ?? null,
        customerEmailDomain: rawEmail?.split('@')[1] ?? null,
      }
    );
  }

  // Resolve creator profile
  let creatorProfileId = profileId;

  if (!creatorProfileId && handle) {
    const [profile] = await db
      .select({ id: creatorProfiles.id })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.usernameNormalized, handle.toLowerCase()))
      .limit(1);

    creatorProfileId = profile?.id ?? null;
  }

  if (!creatorProfileId) {
    throw new StripeReconciliationRequiredError(
      'tip_unattributed',
      'Tip checkout completed but no creator profile found',
      {
        handle: handle ?? null,
        checkoutSessionId: session.id,
        amountTotal: session.amount_total ?? null,
      }
    );
  }

  // Get payment intent ID from the session
  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : (session.payment_intent?.id ?? `cs_${session.id}`);

  const tipperEmail =
    session.customer_details?.email ?? session.customer_email ?? null;
  const tipperName = session.customer_details?.name ?? null;

  const [inserted] = await db
    .insert(tips)
    .values({
      creatorProfileId,
      amountCents: session.amount_total ?? 0,
      currency: 'USD',
      paymentIntentId,
      stripeCheckoutSessionId: session.id,
      contactEmail: tipperEmail,
      tipperName,
      status: 'completed',
      platformFeeCents: platformFeeCents ?? null,
      metadata: {
        source: 'checkout',
        ...session.metadata,
      },
    })
    .onConflictDoNothing({ target: tips.paymentIntentId })
    .returning({ id: tips.id });

  if (!inserted) {
    logger.info('Duplicate tip checkout event, record already exists', {
      session_id: session.id,
      payment_intent: paymentIntentId,
    });
    return;
  }

  logger.info('Tip received via checkout:', {
    tip_id: inserted.id,
    artist_handle: handle,
    amount_cents: session.amount_total,
    session_id: session.id,
    tipper_email: tipperEmail,
  });

  // Process fan data pipeline: audience upsert + thank-you email.
  // Only runs when `inserted` is truthy (not a duplicate), providing idempotency.
  // Wrapped in try/catch so failures don't cause 500 → Stripe retries.
  if (tipperEmail) {
    try {
      const result = await processTipCompleted({
        profileId: creatorProfileId,
        email: tipperEmail,
        name: tipperName,
        amountCents: session.amount_total ?? 0,
        source: 'tip',
        metadata: { paymentIntentId, checkoutSessionId: session.id },
      });

      if (result.errors.length > 0) {
        logger.warn('Tip post-processing had errors', {
          tip_id: inserted.id,
          errors: result.errors,
        });
      }
    } catch (error) {
      logger.error('Tip post-processing threw unexpectedly', {
        tip_id: inserted.id,
        error,
      });
    }
  }
}

async function handleChargeRefunded(charge: Stripe.Charge) {
  const paymentIntentId =
    typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : charge.payment_intent?.id;

  if (!paymentIntentId) {
    logger.warn('Charge refunded but no payment_intent ID', {
      charge_id: charge.id,
    });
    return;
  }

  const [updated] = await db
    .update(tips)
    .set({
      status: 'refunded',
      updatedAt: new Date(),
    })
    .where(eq(tips.paymentIntentId, paymentIntentId))
    .returning({ id: tips.id });

  if (updated) {
    logger.info('Tip refunded:', {
      tip_id: updated.id,
      payment_intent: paymentIntentId,
      charge_id: charge.id,
    });
  } else {
    logger.info('Charge refunded but no matching tip found', {
      payment_intent: paymentIntentId,
      charge_id: charge.id,
    });
  }
}
