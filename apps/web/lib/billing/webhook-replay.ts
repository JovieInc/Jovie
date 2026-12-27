import {
  and,
  asc,
  sql as drizzleSql,
  eq,
  isNull,
  lt,
  or,
  type SQL,
} from 'drizzle-orm';
import type Stripe from 'stripe';
import { db } from '@/lib/db';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { merchOrders } from '@/lib/db/schema/merch';
import { captureWarning } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import {
  handleMerchChargeRefunded,
  handleMerchCheckoutCompleted,
  handleMerchCheckoutPaymentFailed,
} from '@/lib/merch/orders';
import {
  parseStripeLedgerKey,
  type StripeLedgerEndpoint,
  stripeEventOwner,
} from '@/lib/stripe/webhooks/event-ledger';
import { resolveMerchWebhookAction } from '@/lib/stripe/webhooks/merch-event-routing';
import { processStripeWebhookEvent } from '@/lib/stripe/webhooks/process-event';
import {
  isStripeReconciliationRequiredError,
  isTestModeOrphanEvent,
  markStripeEventNeedsReconciliation,
  markStripeEventTestModeOrphan,
  reconciledAtOnSuccess,
  reconciledStatusOnSuccess,
} from '@/lib/stripe/webhooks/reconciliation';
import { logger } from '@/lib/utils/logger';

const WEBHOOK_REDRIVE_AFTER_MS = 2 * 60 * 60 * 1000;
const WEBHOOK_PROCESSING_LEASE_MS = 10 * 60 * 1000;
const WEBHOOK_REDRIVE_LIMIT = 10;

interface ReplayRow {
  id: string;
  stripeEventId: string;
  type: string;
  payload: unknown;
  stripeCreatedAt: Date | null;
}

interface ReplayIssue {
  stripeEventId: string;
  type: string;
  reason: string;
}

export interface WebhookReplaySummary {
  processed: number;
  blocked: ReplayIssue[];
  failed: ReplayIssue[];
  /** Still cannot be applied (e.g. price not mapped yet); stays queued. */
  needsReconciliation: ReplayIssue[];
  /** Test-mode events with no owner here, closed as processed with a reason. */
  testModeOrphans: ReplayIssue[];
}

class ManualStripeReplayRequiredError extends Error {
  constructor(eventType: string) {
    super(
      `Replay requires Stripe Dashboard delivery because the canonical ${eventType} handler may cancel a live subscription`
    );
    this.name = 'ManualStripeReplayRequiredError';
  }
}

export interface WebhookReplayOptions {
  /** Only rows whose stored payload says livemode false (backlog tooling). */
  readonly testModeOnly?: boolean;
  readonly limit?: number;
}

/** Re-drive stored webhook events through the canonical idempotent processors. */
export async function replayUnprocessedStripeWebhooks(
  now = new Date(),
  options: WebhookReplayOptions = {}
): Promise<WebhookReplaySummary> {
  const stuckBefore = new Date(now.getTime() - WEBHOOK_REDRIVE_AFTER_MS);
  const testModeFilter = options.testModeOnly
    ? drizzleSql`${stripeWebhookEvents.payload} ->> 'livemode' = 'false'`
    : undefined;
  const candidates = await withSystemIngestionSession(tx =>
    tx
      .select({
        id: stripeWebhookEvents.id,
        stripeEventId: stripeWebhookEvents.stripeEventId,
        type: stripeWebhookEvents.type,
        payload: stripeWebhookEvents.payload,
        stripeCreatedAt: stripeWebhookEvents.stripeCreatedAt,
      })
      .from(stripeWebhookEvents)
      .where(
        and(
          isNull(stripeWebhookEvents.processedAt),
          lt(stripeWebhookEvents.createdAt, stuckBefore),
          claimable(now),
          testModeFilter
        )
      )
      .orderBy(
        // Real payments first: a test-mode backlog must never delay one.
        asc(
          drizzleSql`case when ${stripeWebhookEvents.payload} ->> 'livemode' = 'false' then 1 else 0 end`
        ),
        asc(
          drizzleSql`coalesce(${stripeWebhookEvents.processingStartedAt}, ${stripeWebhookEvents.createdAt})`
        ),
        asc(stripeWebhookEvents.createdAt),
        asc(stripeWebhookEvents.id)
      )
      .limit(options.limit ?? WEBHOOK_REDRIVE_LIMIT)
  );

  const summary: WebhookReplaySummary = {
    processed: 0,
    blocked: [],
    failed: [],
    needsReconciliation: [],
    testModeOrphans: [],
  };

  for (const candidate of candidates) {
    await replayOne(candidate, now, summary);
  }

  return summary;
}

async function replayOne(
  candidate: ReplayRow,
  now: Date,
  summary: WebhookReplaySummary
): Promise<void> {
  const [claimed] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: now })
      .where(
        and(
          eq(stripeWebhookEvents.id, candidate.id),
          isNull(stripeWebhookEvents.processedAt),
          claimable(now)
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!claimed) return;

  let event: Stripe.Event | null = null;
  try {
    event = parseStoredEvent(candidate);
    if (!event) {
      throw new Error('Stored webhook payload is not a valid Stripe event');
    }

    const processedBy = await dispatchStoredEvent(
      event,
      parseStripeLedgerKey(candidate.stripeEventId).endpoint
    );

    const [marked] = await withSystemIngestionSession(tx =>
      tx
        .update(stripeWebhookEvents)
        .set({
          processedAt: now,
          processedBy,
          processingStartedAt: null,
          reconciliationStatus: reconciledStatusOnSuccess,
          reconciledAt: reconciledAtOnSuccess(now),
        })
        .where(owned(candidate.id, now))
        .returning({ id: stripeWebhookEvents.id })
    );

    if (!marked) {
      throw new Error('Webhook replay lease was lost before completion');
    }
    summary.processed++;
  } catch (error) {
    // Keep this attempt's timestamp until the existing lease expires. Retrying
    // oldest attempts first prevents blocked/poison events from occupying every
    // batch forever, without marking them processed or claiming healthy recovery.

    const reason = error instanceof Error ? error.message : String(error);
    const issue = {
      stripeEventId: candidate.stripeEventId,
      type: candidate.type,
      reason,
    };

    if (error instanceof ManualStripeReplayRequiredError) {
      summary.blocked.push(issue);
      return;
    }

    if (
      isStripeReconciliationRequiredError(error) &&
      event &&
      isTestModeOrphanEvent(event, error)
    ) {
      // Never money: close it so it cannot fail every run (JOV-7558).
      try {
        await markStripeEventTestModeOrphan({
          webhookRecordId: candidate.id,
          stripeEventId: candidate.stripeEventId,
          eventType: candidate.type,
          route: '/api/cron/billing-reconciliation',
          error,
          leaseStartedAt: now,
          now,
        });
        summary.testModeOrphans.push(issue);
        return;
      } catch (markError) {
        void captureWarning('Test-mode orphan closure failed', undefined, {
          operation: 'billing/webhook-replay',
        });

        issue.reason = `${reason}; test-mode orphan close failed: ${
          markError instanceof Error ? markError.message : String(markError)
        }`;
        logger.warn('[billing-webhook-replay] stored event failed', issue);
        summary.failed.push(issue);
        return;
      }
    }

    if (isStripeReconciliationRequiredError(error)) {
      // Keep the lease (see above) and refresh the durable marker. A failed
      // write is reported as a replay failure, never as processed.
      try {
        await markStripeEventNeedsReconciliation({
          webhookRecordId: candidate.id,
          stripeEventId: candidate.stripeEventId,
          eventType: candidate.type,
          route: '/api/cron/billing-reconciliation',
          error,
          leaseStartedAt: now,
          keepLease: true,
          now,
        });
        summary.needsReconciliation.push(issue);
        return;
      } catch (markError) {
        issue.reason = `${reason}; reconciliation marker failed: ${
          markError instanceof Error ? markError.message : String(markError)
        }`;
      }
    }

    void captureWarning(
      '[billing-webhook-replay] stored event failed',
      undefined,
      { operation: 'billing/webhook-replay' }
    );
    logger.warn('[billing-webhook-replay] stored event failed', issue);
    summary.failed.push(issue);
  }
}

function claimable(now: Date): SQL | undefined {
  const leaseCutoff = new Date(now.getTime() - WEBHOOK_PROCESSING_LEASE_MS);
  return or(
    isNull(stripeWebhookEvents.processingStartedAt),
    lt(stripeWebhookEvents.processingStartedAt, leaseCutoff)
  );
}

function owned(id: string, startedAt: Date): SQL | undefined {
  return and(
    eq(stripeWebhookEvents.id, id),
    eq(stripeWebhookEvents.processingStartedAt, startedAt),
    isNull(stripeWebhookEvents.processedAt)
  );
}

export function parseStoredEvent(candidate: {
  stripeEventId: string;
  type: string;
  payload: unknown;
  stripeCreatedAt: Date | null;
}): Stripe.Event | null {
  if (!candidate.payload || typeof candidate.payload !== 'object') return null;

  const payload = candidate.payload as Record<string, unknown>;
  if (
    payload.id !==
      parseStripeLedgerKey(candidate.stripeEventId).stripeEventId ||
    payload.type !== candidate.type ||
    !payload.data ||
    typeof payload.data !== 'object'
  ) {
    return null;
  }

  const created =
    typeof payload.created === 'number'
      ? payload.created
      : candidate.stripeCreatedAt
        ? Math.floor(candidate.stripeCreatedAt.getTime() / 1000)
        : null;
  if (created === null) return null;

  return { ...(candidate.payload as Stripe.Event), created };
}

/**
 * Run a stored event through its endpoint's handler and return that endpoint.
 * A billing-keyed row may predate the per-endpoint split and belong to merch,
 * so its payload decides.
 */
async function dispatchStoredEvent(
  event: Stripe.Event,
  endpoint: StripeLedgerEndpoint
): Promise<StripeLedgerEndpoint> {
  if (endpoint === 'tips') {
    throw new Error('Stored tip events are reconciled by hand, not replayed');
  }

  if (
    endpoint === 'merch' ||
    stripeEventOwner(event) === 'merch' ||
    (event.type === 'charge.refunded' && (await isMerchRefund(event)))
  ) {
    await dispatchMerchEvent(event);
    return 'merch';
  }

  if (
    event.type === 'charge.refunded' ||
    event.type === 'charge.dispute.created'
  ) {
    throw new ManualStripeReplayRequiredError(event.type);
  }

  await processStripeWebhookEvent(event, new Date(event.created * 1000));
  return 'billing';
}

async function dispatchMerchEvent(event: Stripe.Event): Promise<void> {
  switch (resolveMerchWebhookAction(event.type)) {
    case 'checkout_completed':
      return handleMerchCheckoutCompleted(
        event.data.object as Stripe.Checkout.Session
      );
    case 'payment_failed':
      return handleMerchCheckoutPaymentFailed(
        event.data.object as Stripe.Checkout.Session
      );
    case 'charge_refunded':
      return handleMerchChargeRefunded(event.data.object as Stripe.Charge);
    case 'unhandled':
      return;
  }
}

async function isMerchRefund(event: Stripe.Event): Promise<boolean> {
  const charge = event.data.object as Stripe.Charge;
  const paymentIntentId =
    typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : (charge.payment_intent?.id ?? null);
  if (!paymentIntentId) return false;

  const [order] = await db
    .select({ id: merchOrders.id })
    .from(merchOrders)
    .where(eq(merchOrders.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  return Boolean(order);
}
