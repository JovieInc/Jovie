import { type NextRequest, NextResponse } from 'next/server';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { sendOutboundSmsBestEffort } from '@/lib/notifications/providers/sms/outbound-sms';
import {
  claimWebhookEventForProcessing,
  clearWebhookEventClaim,
  handleVerifiedInbound,
  markWebhookEventProcessed,
  recordWebhookEvent,
  verifyInboundSmsWebhook,
} from '@/lib/notifications/sms-webhook';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * Inbound SMS webhook (Twilio).
 *
 * Critical invariants:
 * - Read raw body BEFORE any JSON.parse so HMAC verification works on the
 *   exact bytes the provider signed (codex ENG-N1).
 * - STOP / HELP / STOPALL / UNSUBSCRIBE / CANCEL / END / QUIT process
 *   regardless of feature flags (TCPA mandate; codex F15).
 * - Insert webhookEvents OUTSIDE the main transaction with ON CONFLICT
 *   DO NOTHING. Duplicate provider event id returns 200 without
 *   reprocessing (codex F4 + decision row #30).
 * - Mark processed=true only after the main transaction commits.
 * - Return code taxonomy (codex F16): 401 invalid sig, 400 malformed,
 *   200 dup/idempotent, 500 DB-down (Twilio retries ~24h).
 */
export async function POST(request: NextRequest) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { error: 'Bad request' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const fullUrl = request.nextUrl.toString();

  const verification = await verifyInboundSmsWebhook({
    rawBody,
    headers: request.headers,
    fullUrl,
  });

  if ('reason' in verification) {
    if (verification.kind === 'signature_invalid') {
      logger.warn('SMS webhook signature invalid', {
        reason: verification.reason,
      });
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: verification.reason },
      { status: verification.status, headers: NO_STORE_HEADERS }
    );
  }

  const { message, providerEventId } = verification;

  // Persist the raw delivery first so duplicate events short-circuit
  // ONLY when they were already fully processed. If a prior attempt
  // crashed before processed=true was set, we must let the retry flow
  // through so the event isn't permanently dropped (codex F4 + F6).
  let dedupe: {
    isFirstSeen: boolean;
    alreadyProcessed: boolean;
    webhookEventId: string;
  };
  try {
    const formObj = Object.fromEntries(new URLSearchParams(rawBody));
    dedupe = await recordWebhookEvent({
      provider: message.provider,
      eventId: providerEventId,
      payload: formObj,
    });
  } catch (error) {
    captureCriticalError('SMS webhook event record failed', error, {
      providerEventId,
    });
    return NextResponse.json(
      { error: 'Internal error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!dedupe.isFirstSeen && dedupe.alreadyProcessed) {
    logger.info('SMS webhook duplicate event ignored (already processed)', {
      providerEventId,
    });
    return NextResponse.json(
      { ok: true, idempotent: true },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
  if (!dedupe.isFirstSeen) {
    logger.warn('SMS webhook retry of unprocessed event — replaying', {
      providerEventId,
    });
  }

  const claimAcquired = await claimWebhookEventForProcessing(
    dedupe.webhookEventId
  );
  if (!claimAcquired) {
    logger.info('SMS webhook event already being processed — acking provider', {
      providerEventId,
    });
    return NextResponse.json(
      { ok: true, status: 'processing' },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const nativeSmsEnabled =
    env.NATIVE_SMS_ENABLED === 'true' || env.NATIVE_SMS_ENABLED === '1';

  let result: Awaited<ReturnType<typeof handleVerifiedInbound>>;
  try {
    result = await handleVerifiedInbound({
      verified: verification,
      webhookEventId: dedupe.webhookEventId,
      nativeSmsEnabled,
    });
  } catch (error) {
    await clearWebhookEventClaim(dedupe.webhookEventId);
    throw error;
  }

  // Mark processed only after the handler returned successfully. For 5xx we
  // clear the claim lease so the provider retry can reclaim and replay.
  if (result.status < 500) {
    try {
      await markWebhookEventProcessed(dedupe.webhookEventId);
    } catch (error) {
      captureCriticalError('SMS webhook processed flag update failed', error, {
        providerEventId,
      });
    }
  } else {
    await clearWebhookEventClaim(dedupe.webhookEventId);
  }

  // Outbound auto-replies (STOP ack, HELP, code-not-found) are best-effort
  // and post-commit so the inbound webhook acks before Twilio POST latency.
  const { outboundReply } = result;
  if (outboundReply) {
    scheduleAfter(() =>
      sendOutboundSmsBestEffort({
        to: outboundReply.to,
        body: outboundReply.body,
        source: `sms_webhook_${result.kind}`,
        providerEventId,
        metadata: { kind: result.kind },
      })
    );
  }

  return NextResponse.json(
    { ok: true, kind: result.kind },
    { status: result.status, headers: NO_STORE_HEADERS }
  );
}
