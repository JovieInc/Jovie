/**
 * Stripe Webhooks Handler
 * Handles subscription events and updates user billing status
 * Webhooks are the source of truth for billing status
 *
 * Hardened with:
 * - Event ordering via stripeCreatedAt to skip stale events
 * - Optimistic locking to prevent concurrent overwrites
 * - Audit logging for all state changes
 * - Expanded payment failure handling
 *
 * Security Notes:
 * - Stripe customer IDs and subscription IDs are considered PII and are NOT logged
 * - Only internal user IDs, event IDs, event types, and price IDs are safe to log
 * - All errors are sent to error tracking with sanitized context
 *
 * Architecture:
 * - This route handles signature verification and idempotency
 * - Idempotency relies on the unique constraint on stripe_event_id (not transactions)
 * - Neon HTTP driver does not support transactions; operations are sequential
 * - Event processing is delegated to domain-specific handlers via getHandler()
 * - Handlers are registered in lib/stripe/webhooks/registry.ts
 */

import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import { stripeTimestampToDate } from '@/lib/stripe/webhooks';
import {
  beginStripeWebhookLedger,
  buildStripeSignatureFailureContext,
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
import { processStripeWebhookEvent } from '@/lib/stripe/webhooks/process-event';
import {
  isStripeReconciliationRequiredError,
  isTestModeOrphanEvent,
  markStripeEventNeedsReconciliation,
  markStripeEventTestModeOrphan,
  TEST_MODE_ORPHAN,
} from '@/lib/stripe/webhooks/reconciliation';
import { logger } from '@/lib/utils/logger';

// Force Node.js runtime for Stripe SDK compatibility
export const runtime = 'nodejs';

const ROUTE = '/api/stripe/webhooks';
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function POST(request: NextRequest) {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    captureRevenueSpineFailure({
      stage: 'webhook',
      failureCode: 'configuration_missing',
      severity: 'blocked',
    });
    Sentry.addBreadcrumb({
      category: 'billing',
      message:
        'Webhook received but STRIPE_WEBHOOK_SECRET is missing — all webhooks will fail',
      level: 'fatal',
    });
    await captureCriticalError(
      'STRIPE_WEBHOOK_SECRET is not configured — production webhooks are broken',
      new Error('Missing STRIPE_WEBHOOK_SECRET environment variable'),
      { route: ROUTE }
    );
    return stripeWebhookErrorResponse('Webhook not configured', 500);
  }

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
      // Unsigned POSTs are expected probe/scanner noise on a public webhook.
      // Reject them, but do not page Sentry. Stripe always sends
      // `stripe-signature`. Invalid signatures below remain critical.
      logger.warn('[Stripe Webhook] Missing stripe-signature header');
      return stripeWebhookErrorResponse('Missing signature', 400);
    }

    // Verify webhook signature
    let event: Stripe.Event;
    try {
      event = constructVerifiedStripeEvent(body, signature, webhookSecret);
    } catch (error) {
      captureRevenueSpineFailure({
        stage: 'webhook',
        failureCode: 'invalid_signature',
        severity: 'unknown',
      });
      await captureCriticalError(
        'Invalid Stripe webhook signature',
        error,
        buildStripeSignatureFailureContext(
          body,
          signature,
          webhookSecret,
          ROUTE
        )
      );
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
    const claimedLeaseStartedAt = leaseStartedAt;
    const stripeCreatedAt = stripeTimestampToDate(event.created);

    const leaseClaimed = true;
    try {
      await runStripeWebhookHandler(ROUTE, () =>
        processStripeWebhookEvent(event, stripeCreatedAt)
      );

      await finalizeStripeWebhookEventRecord({
        webhookRecordId,
        leaseStartedAt: claimedLeaseStartedAt,
      });
    } catch (processingError) {
      // A verified event that cannot be applied yet (unmapped price) may be
      // acknowledged only once it is durably marked for reconciliation. If
      // that write fails, fall through to the 5xx path so Stripe retries.
      if (
        isStripeReconciliationRequiredError(processingError) &&
        leaseClaimed &&
        leaseStartedAt &&
        webhookRecordId
      ) {
        try {
          // A test-mode event whose owner does not exist here (canary, CI or
          // staging checkout on the shared test account) can never apply.
          // Close it as processed with its reason instead of 500ing until
          // Stripe gives up and the row is stranded (JOV-14727).
          if (isTestModeOrphanEvent(event, processingError)) {
            await markStripeEventTestModeOrphan({
              webhookRecordId,
              stripeEventId: event.id,
              eventType: event.type,
              route: ROUTE,
              error: processingError,
              leaseStartedAt,
            });
            await markStripeEventReplayProcessed(event.id);
            return stripeWebhookReceivedResponse({
              disposition: TEST_MODE_ORPHAN,
            });
          }
          await markStripeEventNeedsReconciliation({
            webhookRecordId,
            stripeEventId: event.id,
            eventType: event.type,
            route: ROUTE,
            error: processingError,
            leaseStartedAt,
          });
          await markStripeEventReplayProcessed(event.id);
          return stripeWebhookReceivedResponse({
            reconciliation: 'needs_reconciliation',
          });
        } catch (captureError) {
          logger.warn('Stripe webhook reconciliation capture failed', {
            eventId: event.id,
            error: captureError,
          });
        }
      }
      captureRevenueSpineFailure({
        stage: 'webhook',
        severity: 'blocked',
        error: processingError,
      });
      // Release the lease on handled failures so Stripe retries immediately;
      // an abrupt process exit still self-heals when the lease expires.
      if (leaseClaimed) {
        try {
          await releaseStripeWebhookLease({
            webhookRecordId,
            leaseStartedAt,
          });
        } catch (leaseReleaseError) {
          logger.warn('Stripe webhook lease release failed', {
            eventId: event.id,
            error: leaseReleaseError,
          });
        }
      }
      await captureCriticalError(
        'Stripe webhook processing failed',
        processingError,
        {
          route: ROUTE,
          eventId: event.id,
          eventType: event.type,
        }
      );
      return NextResponse.json(
        { error: 'Webhook processing failed' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    await markStripeEventReplayProcessed(event.id);
    return stripeWebhookReceivedResponse();
  } catch (error) {
    captureRevenueSpineFailure({
      stage: 'webhook',
      severity: 'blocked',
      error,
    });
    await captureCriticalError('Stripe webhook processing failed', error, {
      route: ROUTE,
    });
    return stripeWebhookErrorResponse('Webhook processing failed', 500);
  }
}

// Only allow POST requests (webhooks)
export async function GET() {
  return NextResponse.json(
    { error: 'Method not allowed' },
    { status: 405, headers: NO_STORE_HEADERS }
  );
}
