import 'server-only';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  hasRecentDispatch,
  markRecentDispatch,
} from '@/lib/webhooks/recent-dispatch';

export const STRIPE_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;
/** Must stay below the 30 s function limit in vercel.json, or it never fires. */
export const STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS = 25_000;
/** The Redis client can retry an unresponsive server past the function limit. */
export const STRIPE_WEBHOOK_REPEAT_CHECK_TIMEOUT_MS = 1_000;
export const STRIPE_WEBHOOK_REPEAT_TTL_SECONDS = 6 * 60 * 60;

export type StripeWebhookRoute =
  | '/api/stripe/webhooks'
  | '/api/webhooks/stripe-connect'
  | '/api/webhooks/stripe-merch'
  | '/api/webhooks/stripe-tips';

/** Returns null when the body is over the limit. */
export async function readStripeWebhookBody(
  request: NextRequest
): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (declared > STRIPE_WEBHOOK_MAX_BODY_BYTES) return null;

  const body = await request.text();
  return Buffer.byteLength(body, 'utf8') > STRIPE_WEBHOOK_MAX_BODY_BYTES
    ? null
    : body;
}

export function stripeWebhookTooLargeResponse(): NextResponse {
  return NextResponse.json(
    { error: 'Payload too large' },
    { status: 413, headers: NO_STORE_HEADERS }
  );
}

// Stripe delivers one event ID to every subscribed endpoint, so each route has
// its own key. A shared key would let the first to finish silence the others.
function repeatScope(route: StripeWebhookRoute): string {
  return `stripe-event:${route}`;
}

async function withinRepeatLimit<T>(
  operation: Promise<T>,
  fallback: T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>(resolve => {
    timer = setTimeout(
      () => resolve(fallback),
      STRIPE_WEBHOOK_REPEAT_CHECK_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([operation, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** A 200 for an event this endpoint already finished, otherwise null. */
export async function repeatedStripeEventResponse(
  route: StripeWebhookRoute,
  eventId: string
): Promise<NextResponse | null> {
  const repeated = await withinRepeatLimit(
    hasRecentDispatch(repeatScope(route), eventId),
    false
  );
  if (!repeated) return null;
  return NextResponse.json(
    { received: true, deduplicated: true },
    { headers: NO_STORE_HEADERS }
  );
}

/**
 * Call only once the event is applied. An event waiting for reconciliation
 * must stay unmarked so a redelivery can still apply it.
 */
export async function markStripeEventFinished(
  route: StripeWebhookRoute,
  eventId: string
): Promise<void> {
  await withinRepeatLimit(
    markRecentDispatch(
      repeatScope(route),
      eventId,
      STRIPE_WEBHOOK_REPEAT_TTL_SECONDS
    ),
    undefined
  );
}

export class StripeWebhookTimeoutError extends Error {
  constructor(route: StripeWebhookRoute) {
    super(`Stripe webhook processing timed out for ${route}`);
    this.name = 'StripeWebhookTimeoutError';
  }
}

/**
 * Bounds the response, not the work: a timed-out handler may still be running.
 * Callers that hold a lease must keep it on StripeWebhookTimeoutError, so a
 * retry cannot run beside the first attempt.
 */
export async function runStripeWebhookHandler<T>(
  route: StripeWebhookRoute,
  handler: () => Promise<T>
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new StripeWebhookTimeoutError(route)),
      STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([handler(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
