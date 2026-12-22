/**
 * Per-endpoint Stripe event ledger (JOV-17826).
 *
 * Stripe delivers one event to every endpoint subscribed to its type, so an
 * event being finished at one endpoint says nothing about the others. Each
 * endpoint therefore opens, claims and closes its own stripe_webhook_events
 * row. Billing keeps the bare Stripe event id as its key; the others prefix it.
 *
 * Rows written before this split share the bare key whichever endpoint wrote
 * them and have no processed_by, so billing does not take one as proof that it
 * handled an event type another endpoint also receives.
 */
import { and, sql as drizzleSql, eq, isNotNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { resolveMerchWebhookAction } from './merch-event-routing';
import { getStripeObjectId, stripeTimestampToDate } from './utils';

export type StripeLedgerEndpoint = 'billing' | 'merch' | 'tips';

const PREFIXED_ENDPOINTS = ['merch', 'tips'] as const;

/** Types that reach billing and at least one other endpoint. */
const SHARED_EVENT_TYPES: ReadonlySet<string> = new Set([
  'checkout.session.completed',
  'charge.refunded',
]);

export function stripeLedgerKey(
  endpoint: StripeLedgerEndpoint,
  stripeEventId: string
): string {
  return endpoint === 'billing'
    ? stripeEventId
    : `${endpoint}:${stripeEventId}`;
}

export function parseStripeLedgerKey(key: string): {
  readonly endpoint: StripeLedgerEndpoint;
  readonly stripeEventId: string;
} {
  for (const endpoint of PREFIXED_ENDPOINTS) {
    const prefix = `${endpoint}:`;
    if (key.startsWith(prefix)) {
      return { endpoint, stripeEventId: key.slice(prefix.length) };
    }
  }
  return { endpoint: 'billing', stripeEventId: key };
}

/**
 * The endpoint an event belongs to, when the event itself says so. Null means
 * the payload does not settle it and each endpoint must look it up. Merch owns
 * only the types it handles; an expired merch checkout stays with billing.
 */
export function stripeEventOwner(event: {
  readonly type: string;
  readonly data: { readonly object: unknown };
}): StripeLedgerEndpoint | null {
  const isCheckout = event.type.startsWith('checkout.session.');
  if (!isCheckout && event.type !== 'charge.refunded') return null;

  const object = event.data.object as {
    readonly mode?: string | null;
    readonly subscription?: unknown;
    readonly metadata?: Readonly<Record<string, string>> | null;
  };
  if (isCheckout && (object.mode === 'subscription' || object.subscription)) {
    return 'billing';
  }
  if (object.metadata?.merch_order_id) {
    return resolveMerchWebhookAction(event.type) === 'unhandled'
      ? null
      : 'merch';
  }
  if (object.metadata?.source === 'tip_checkout') return 'tips';
  return null;
}

/** Find or create this endpoint's row, and report whether it already finished. */
export async function openStripeLedgerRow(
  endpoint: StripeLedgerEndpoint,
  event: Stripe.Event
): Promise<{ readonly id: string; readonly finished: boolean }> {
  const key = stripeLedgerKey(endpoint, event.id);
  const [inserted] = await withSystemIngestionSession(tx =>
    tx
      .insert(stripeWebhookEvents)
      .values({
        stripeEventId: key,
        type: event.type,
        stripeObjectId: getStripeObjectId(event),
        stripeCreatedAt: stripeTimestampToDate(event.created),
        payload: { ...event },
      })
      .onConflictDoNothing()
      .returning({ id: stripeWebhookEvents.id })
  );
  if (inserted) return { id: inserted.id, finished: false };

  const [existing] = await withSystemIngestionSession(tx =>
    tx
      .select({
        id: stripeWebhookEvents.id,
        processedAt: stripeWebhookEvents.processedAt,
        processedBy: stripeWebhookEvents.processedBy,
      })
      .from(stripeWebhookEvents)
      .where(eq(stripeWebhookEvents.stripeEventId, key))
      .limit(1)
  );
  if (!existing) {
    throw new Error(
      'Webhook record disappeared after conflict — possible data race'
    );
  }
  if (!existing.processedAt) return { id: existing.id, finished: false };
  const owner = stripeEventOwner(event);
  if (
    existing.processedBy === endpoint ||
    !SHARED_EVENT_TYPES.has(event.type) ||
    (owner !== null && owner !== endpoint)
  ) {
    return { id: existing.id, finished: true };
  }

  // Another endpoint may have closed this row. Reopen it once: the handlers
  // tolerate a repeat, and closing it here records processed_by.
  await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processedAt: null, processingStartedAt: null })
      .where(
        and(
          eq(stripeWebhookEvents.id, existing.id),
          isNotNull(stripeWebhookEvents.processedAt),
          drizzleSql`${stripeWebhookEvents.processedBy} IS DISTINCT FROM ${endpoint}`
        )
      )
  );
  return { id: existing.id, finished: false };
}
