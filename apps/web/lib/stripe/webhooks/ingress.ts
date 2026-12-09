/**
 * Stripe webhook ingress: bounded bodies, signature verification, replay-storm
 * guards (Redis + `stripe_webhook_events`), and processing timeouts.
 *
 * Downstream Stripe SDK usage belongs in `@/lib/stripe/client` with
 * `withStripeRetry` — see `no-direct-stripe-client` ESLint rule (JOV-6043).
 */
import 'server-only';

import { createHash } from 'node:crypto';
import { and, sql as drizzleSql, eq, isNull, lt, or } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import type Stripe from 'stripe';

import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { env } from '@/lib/env-server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { withTimeout } from '@/lib/resilience/primitives';
import { stripe } from '@/lib/stripe/client';
import { MERCH_STALE_PROCESSING_CLAIM_MS } from '@/lib/stripe/webhooks/merch-event-routing';
import {
  reconciledAtOnSuccess,
  reconciledStatusOnSuccess,
} from '@/lib/stripe/webhooks/reconciliation';
import {
  getStripeObjectId,
  stripeTimestampToDate,
} from '@/lib/stripe/webhooks/utils';
import {
  hasRecentDispatch,
  markRecentDispatch,
} from '@/lib/webhooks/recent-dispatch';

/** Stripe event payloads are small; reject oversized bodies early. */
export const STRIPE_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;

/** Stay under platform limits while bounding handler + downstream Stripe work. */
export const STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS = 55_000;

/** Redis replay-storm guard TTL (matches Linear webhook dedupe horizon). */
export const STRIPE_WEBHOOK_REPLAY_DEDUPE_TTL_SECONDS = 6 * 60 * 60;

const REPLAY_SCOPE = 'stripe-event';

export class StripeWebhookBodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Stripe webhook body exceeds ${maxBytes} bytes`);
    this.name = 'StripeWebhookBodyTooLargeError';
  }
}

function parseContentLength(header: string | null): number | null {
  if (!header) return null;
  const parsed = Number.parseInt(header, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function readBoundedStripeWebhookBody(
  request: NextRequest
): Promise<string> {
  const declared = parseContentLength(request.headers.get('content-length'));
  if (declared !== null && declared > STRIPE_WEBHOOK_MAX_BODY_BYTES) {
    throw new StripeWebhookBodyTooLargeError(STRIPE_WEBHOOK_MAX_BODY_BYTES);
  }

  const body = await request.text();
  if (Buffer.byteLength(body, 'utf8') > STRIPE_WEBHOOK_MAX_BODY_BYTES) {
    throw new StripeWebhookBodyTooLargeError(STRIPE_WEBHOOK_MAX_BODY_BYTES);
  }
  return body;
}

export function stripeWebhookReceivedResponse(
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    { received: true, ...extra },
    { headers: NO_STORE_HEADERS }
  );
}

export function stripeWebhookErrorResponse(
  message: string,
  status: number,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { ...NO_STORE_HEADERS, ...extraHeaders },
    }
  );
}

function canaryWebhookSecret(primarySecret: string): string | null {
  if (env.VERCEL_ENV === 'production') return null;
  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? '';
  if (!secretKey.startsWith('sk_test_') && !secretKey.startsWith('rk_test_')) {
    return null;
  }
  const canarySecret = env.STRIPE_CANARY_WEBHOOK_SECRET?.trim();
  if (!canarySecret || canarySecret === primarySecret) return null;
  return canarySecret;
}

export function constructVerifiedStripeEvent(
  body: string,
  signature: string,
  webhookSecret: string
): Stripe.Event {
  try {
    return stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (primaryError) {
    const alternateSecret = canaryWebhookSecret(webhookSecret);
    if (!alternateSecret) throw primaryError;
    let canaryEvent: Stripe.Event;
    try {
      canaryEvent = stripe.webhooks.constructEvent(
        body,
        signature,
        alternateSecret
      );
    } catch {
      throw primaryError;
    }
    if (canaryEvent.livemode !== false) throw primaryError;
    return canaryEvent;
  }
}

export function buildStripeSignatureFailureContext(
  body: string,
  signatureHeader: string,
  webhookSecret: string,
  route: string
): Record<string, unknown> {
  let unverifiedEventId: string | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      typeof (parsed as { id?: unknown }).id === 'string'
    ) {
      unverifiedEventId = (parsed as { id: string }).id;
    }
  } catch {
    // Body was not JSON — nothing to attribute.
  }

  const signatureTimestamp = /(?:^|,)t=(\d+)/.exec(signatureHeader)?.[1];
  const signatureSchemeCount = (signatureHeader.match(/(?:^|,)v\d+=/g) ?? [])
    .length;

  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  const endpointMode = secretKey?.startsWith('sk_live_')
    ? 'live'
    : secretKey?.startsWith('sk_test_')
      ? 'test'
      : 'unknown';

  return {
    route,
    error_class: 'stripe_signature_verification_failed',
    unverifiedEventId,
    endpointMode,
    signatureTimestamp,
    signatureSchemeCount,
    webhookSecretFingerprint: createHash('sha256')
      .update(webhookSecret)
      .digest('hex')
      .slice(0, 12),
  };
}

/**
 * Hot-path replay short-circuit after a prior successful delivery was marked
 * in Redis. Durable dedupe remains on `stripe_webhook_events.stripe_event_id`.
 */
export async function shortCircuitStripeEventReplayIfSeen(
  eventId: string
): Promise<NextResponse | null> {
  if (!(await hasRecentDispatch(REPLAY_SCOPE, eventId))) {
    return null;
  }
  return stripeWebhookReceivedResponse({
    deduplicated: true,
    eventId,
  });
}

export async function markStripeEventReplayProcessed(
  eventId: string
): Promise<void> {
  await markRecentDispatch(
    REPLAY_SCOPE,
    eventId,
    STRIPE_WEBHOOK_REPLAY_DEDUPE_TTL_SECONDS
  );
}

export async function runStripeWebhookHandler<T>(
  route: string,
  fn: () => Promise<T>
): Promise<T> {
  return withTimeout(fn(), {
    timeoutMs: STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS,
    context: route,
    timeoutMessage: `Stripe webhook processing timed out for ${route}`,
  });
}

export const STRIPE_WEBHOOK_PROCESSING_LEASE_MS = 5 * 60 * 1000;

export type BeginStripeWebhookLedgerResult =
  | { status: 'already_processed' }
  | { status: 'processing_in_flight' }
  | {
      status: 'ready';
      webhookRecordId: string;
      leaseStartedAt: Date;
      inserted: boolean;
    };

async function insertStripeWebhookEventRow(
  event: Stripe.Event
): Promise<{ id: string } | null> {
  const stripeCreatedAt = stripeTimestampToDate(event.created);
  const [insertedRecord] = await withSystemIngestionSession(tx =>
    tx
      .insert(stripeWebhookEvents)
      .values({
        stripeEventId: event.id,
        type: event.type,
        stripeObjectId: getStripeObjectId(event),
        stripeCreatedAt,
        payload: event as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing()
      .returning({ id: stripeWebhookEvents.id })
  );
  return insertedRecord ?? null;
}

async function loadStripeWebhookEventRow(
  stripeEventId: string
): Promise<{ id: string; processedAt: Date | null } | null> {
  const [existingEvent] = await withSystemIngestionSession(tx =>
    tx
      .select({
        id: stripeWebhookEvents.id,
        processedAt: stripeWebhookEvents.processedAt,
      })
      .from(stripeWebhookEvents)
      .where(eq(stripeWebhookEvents.stripeEventId, stripeEventId))
      .limit(1)
  );
  return existingEvent ?? null;
}

export async function beginStripeWebhookLedger(
  event: Stripe.Event
): Promise<BeginStripeWebhookLedgerResult> {
  const inserted = await insertStripeWebhookEventRow(event);
  let webhookRecordId: string;

  if (inserted) {
    webhookRecordId = inserted.id;
  } else {
    const existing = await loadStripeWebhookEventRow(event.id);
    if (!existing) {
      throw new Error(
        'Stripe webhook record disappeared after conflict — possible data race'
      );
    }
    if (existing.processedAt) {
      return { status: 'already_processed' };
    }
    webhookRecordId = existing.id;
  }

  const leaseCutoff = new Date(Date.now() - STRIPE_WEBHOOK_PROCESSING_LEASE_MS);
  const leaseStartedAt = new Date();
  const [claimedRecord] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: leaseStartedAt })
      .where(
        and(
          eq(stripeWebhookEvents.id, webhookRecordId),
          eq(stripeWebhookEvents.stripeEventId, event.id),
          isNull(stripeWebhookEvents.processedAt),
          or(
            isNull(stripeWebhookEvents.processingStartedAt),
            lt(stripeWebhookEvents.processingStartedAt, leaseCutoff)
          )
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!claimedRecord) {
    return { status: 'processing_in_flight' };
  }

  return {
    status: 'ready',
    webhookRecordId,
    leaseStartedAt,
    inserted: Boolean(inserted),
  };
}

export async function beginMerchStripeWebhookLedger(
  event: Stripe.Event
): Promise<BeginStripeWebhookLedgerResult> {
  const inserted = await insertStripeWebhookEventRow(event);
  let webhookRecordId: string;

  if (inserted) {
    webhookRecordId = inserted.id;
  } else {
    const existing = await loadStripeWebhookEventRow(event.id);
    if (!existing) {
      throw new Error('Stripe merch webhook record disappeared after conflict');
    }
    if (existing.processedAt) {
      return { status: 'already_processed' };
    }
    webhookRecordId = existing.id;
  }

  const now = new Date();
  const staleBefore = new Date(now.getTime() - MERCH_STALE_PROCESSING_CLAIM_MS);
  const [claimed] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: now })
      .where(
        and(
          eq(stripeWebhookEvents.id, webhookRecordId),
          eq(stripeWebhookEvents.stripeEventId, event.id),
          isNull(stripeWebhookEvents.processedAt),
          drizzleSql`(${stripeWebhookEvents.processingStartedAt} IS NULL OR ${stripeWebhookEvents.processingStartedAt} < ${staleBefore})`
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!claimed) {
    return { status: 'processing_in_flight' };
  }

  return {
    status: 'ready',
    webhookRecordId,
    leaseStartedAt: now,
    inserted: Boolean(inserted),
  };
}

export async function releaseStripeWebhookLease(params: {
  webhookRecordId: string;
  leaseStartedAt: Date;
}): Promise<void> {
  await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({ processingStartedAt: null })
      .where(
        and(
          eq(stripeWebhookEvents.id, params.webhookRecordId),
          eq(stripeWebhookEvents.processingStartedAt, params.leaseStartedAt),
          isNull(stripeWebhookEvents.processedAt)
        )
      )
  );
}

export async function clearStripeWebhookLease(
  webhookRecordId: string
): Promise<void> {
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

export async function finalizeStripeWebhookEventRecord(params: {
  webhookRecordId: string;
  leaseStartedAt: Date;
}): Promise<void> {
  const processedAt = new Date();
  const [processedRecord] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({
        processedAt,
        processingStartedAt: null,
        reconciliationStatus: reconciledStatusOnSuccess,
        reconciledAt: reconciledAtOnSuccess(processedAt),
      })
      .where(
        and(
          eq(stripeWebhookEvents.id, params.webhookRecordId),
          eq(stripeWebhookEvents.processingStartedAt, params.leaseStartedAt),
          isNull(stripeWebhookEvents.processedAt)
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!processedRecord) {
    throw new Error(
      'Webhook processing lease ownership was lost before completion'
    );
  }
}
