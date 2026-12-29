/**
 * Resend Webhooks Handler
 * Handles email delivery events for suppression management
 *
 * Supported Events:
 * - email.bounced: Hard/soft bounces - adds to suppression list
 * - email.complained: Spam complaints - adds to suppression list
 * - email.delivered: Delivery confirmation (logged for tracking)
 *
 * Security:
 * - Verifies webhook signature using RESEND_WEBHOOK_SECRET
 * - Uses SVix signature verification (Resend's webhook provider)
 * - Idempotent - duplicate events are safely ignored
 *
 * Architecture:
 * - Raw webhook events are stored for debugging/compliance
 * - Bounce/complaint events trigger automatic suppression
 * - All events are logged for delivery tracking
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

import { otpReceipt } from '@/lib/auth/otp-delivery';
import { db } from '@/lib/db';
import { webhookEvents } from '@/lib/db/schema/suppression';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import { decodeBase64WebhookSecret } from '@/lib/security/webhook-secret-encoding';
import { logger } from '@/lib/utils/logger';
import {
  processBounceOrComplaint,
  processDelivered,
  processOpenOrClick,
  type ResendWebhookPayload,
} from './event-effects';
// Force Node.js runtime for crypto operations
export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;
// While processed=false, processedAt is the claim timestamp. Once processed=true,
// it becomes the completion timestamp, matching the shared Printful/SMS pattern.
const WEBHOOK_PROCESSING_LEASE_MS = 5 * 60 * 1000;

/**
 * Verify Resend webhook signature using SVix format.
 * Resend uses SVix for webhook delivery which has a specific signature format.
 *
 * @param payload - Raw request body
 * @param signature - svix-signature header value
 * @param timestamp - svix-timestamp header value
 * @param messageId - svix-id header value
 * @param secret - Webhook signing secret
 * @returns true if signature is valid
 */
function verifySignature(
  payload: string,
  signature: string,
  timestamp: string,
  messageId: string,
  secret: string
): boolean {
  try {
    // Validate timestamp freshness (5-minute window per Svix guidelines)
    const timestampMs = Number(timestamp) * 1000;
    if (
      Number.isNaN(timestampMs) ||
      Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000
    ) {
      return false;
    }

    // SVix signature format: v1,<base64-signature>
    const signatures = signature.split(' ');
    const signedContent = `${messageId}.${timestamp}.${payload}`;

    // Extract the actual secret (remove whsec_ prefix if present)
    // base64 decoding never throws, so a non-canonical secret must be
    // refused rather than quietly signing with a degenerate key.
    const secretBytes = decodeBase64WebhookSecret(secret);
    if (!secretBytes) {
      return false;
    }

    const expectedSignature = createHmac('sha256', secretBytes)
      .update(signedContent)
      .digest('base64');

    // Check each provided signature
    for (const sig of signatures) {
      const [version, providedSignature] = sig.split(',');
      if (version === 'v1' && providedSignature) {
        const providedBuffer = Buffer.from(providedSignature, 'base64');
        const expectedBuffer = Buffer.from(expectedSignature, 'base64');

        if (
          providedBuffer.length === expectedBuffer.length &&
          timingSafeEqual(providedBuffer, expectedBuffer)
        ) {
          return true;
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const webhookSecret = env.RESEND_WEBHOOK_SECRET;

  // Check if webhook secret is configured
  if (!webhookSecret) {
    logger.warn('[Resend Webhook] RESEND_WEBHOOK_SECRET not configured');
    return NextResponse.json(
      { error: 'Webhook not configured' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  let privateEvent = false;
  let eventId: string | null = null;
  let webhookRecordId: string | null = null;
  let leaseStartedAt: Date | null = null;
  try {
    const body = await request.text();
    const headersList = await headers();

    // Get SVix headers used by Resend
    const svixId = headersList.get('svix-id');
    const svixTimestamp = headersList.get('svix-timestamp');
    const svixSignature = headersList.get('svix-signature');

    if (!svixId || !svixTimestamp || !svixSignature) {
      await captureCriticalError(
        'Missing Resend webhook headers',
        new Error('Missing SVix headers'),
        { route: '/api/webhooks/resend' }
      );
      return NextResponse.json(
        { error: 'Missing webhook headers' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Verify signature
    if (
      !verifySignature(
        body,
        svixSignature,
        svixTimestamp,
        svixId,
        webhookSecret
      )
    ) {
      await captureCriticalError(
        'Invalid Resend webhook signature',
        new Error('Signature verification failed'),
        { route: '/api/webhooks/resend' }
      );
      return NextResponse.json(
        { error: 'Invalid signature' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    // Parse the event
    const event = JSON.parse(body) as ResendWebhookPayload;
    eventId = svixId;
    const receipt = otpReceipt(event);
    privateEvent = !!receipt;
    const receivedAt = Date.now();

    // Record one durable row for this provider/event identity.
    await db
      .insert(webhookEvents)
      .values({
        provider: 'resend',
        eventType: event.type,
        eventId,
        payload: receipt ?? (event as unknown as Record<string, unknown>),
        processed: false,
      })
      .onConflictDoNothing({
        target: [webhookEvents.provider, webhookEvents.eventId],
      });

    // Resolve the durable row after the conflict-safe insert. Row uniqueness
    // prevents duplicate records, but processing still requires an atomic claim.
    const [existingEvent] = await db
      .select({
        id: webhookEvents.id,
        processed: webhookEvents.processed,
      })
      .from(webhookEvents)
      .where(
        and(
          eq(webhookEvents.provider, 'resend'),
          eq(webhookEvents.eventId, eventId)
        )
      )
      .limit(1);

    if (!existingEvent) {
      throw new Error('Resend webhook record disappeared after insert');
    }

    if (existingEvent.processed) {
      // Already processed - return success (idempotent)
      return NextResponse.json(
        { received: true, status: 'already_processed' },
        { headers: NO_STORE_HEADERS }
      );
    }

    webhookRecordId = existingEvent.id;
    const leaseCutoff = new Date(Date.now() - WEBHOOK_PROCESSING_LEASE_MS);
    leaseStartedAt = new Date();
    const claimedLeaseStartedAt = leaseStartedAt;
    const [claimedEvent] = await db
      .update(webhookEvents)
      .set({
        processedAt: claimedLeaseStartedAt,
        error: null,
      })
      .where(
        and(
          eq(webhookEvents.id, webhookRecordId),
          eq(webhookEvents.provider, 'resend'),
          eq(webhookEvents.eventId, eventId),
          eq(webhookEvents.processed, false),
          or(
            isNull(webhookEvents.processedAt),
            lt(webhookEvents.processedAt, leaseCutoff)
          )
        )
      )
      .returning({ id: webhookEvents.id });

    if (!claimedEvent) {
      // The owner may have completed between our first read and claim attempt.
      const [claimState] = await db
        .select({ processed: webhookEvents.processed })
        .from(webhookEvents)
        .where(
          and(
            eq(webhookEvents.id, webhookRecordId),
            eq(webhookEvents.provider, 'resend'),
            eq(webhookEvents.eventId, eventId)
          )
        )
        .limit(1);

      if (!claimState) {
        throw new Error('Resend webhook record disappeared during claim');
      }
      if (claimState.processed) {
        return NextResponse.json(
          { received: true, status: 'already_processed' },
          { headers: NO_STORE_HEADERS }
        );
      }

      // Keep the delivery retryable until the current owner commits completion.
      return NextResponse.json(
        { error: 'Webhook processing in progress' },
        {
          status: 503,
          headers: { ...NO_STORE_HEADERS, 'Retry-After': '5' },
        }
      );
    }

    // Only the signed, claimed event may settle the matching request.
    // Retain normal bounce suppression, without writing recipient audit rows.
    if (receipt?.requestId) {
      const { recordOtpReport } = await import(
        '@/lib/auth/otp-delivery.server'
      );
      await recordOtpReport(event.type, receipt, receivedAt);
    }

    // Process based on event type
    switch (event.type) {
      case 'email.bounced':
      case 'email.complained':
        await processBounceOrComplaint(event, eventId);
        break;

      case 'email.delivered':
        if (!receipt) await processDelivered(event);
        break;

      case 'email.opened':
      case 'email.clicked':
        if (!receipt) await processOpenOrClick(event, eventId);
        break;

      case 'email.sent':
      case 'email.delivery_delayed':
        // Log but don't take action
        logger.info(`[Resend Webhook] ${event.type}`, {
          eventId,
          emailId: event.data.email_id,
        });
        break;

      default:
        logger.warn(`[Resend Webhook] Unknown event type: ${event.type}`, {
          eventId,
        });
    }

    // Only the worker that still owns this exact lease may commit completion.
    const [completedEvent] = await db
      .update(webhookEvents)
      .set({
        processed: true,
        processedAt: new Date(),
        error: null,
      })
      .where(
        and(
          eq(webhookEvents.id, webhookRecordId),
          eq(webhookEvents.provider, 'resend'),
          eq(webhookEvents.eventId, eventId),
          eq(webhookEvents.processed, false),
          eq(webhookEvents.processedAt, claimedLeaseStartedAt)
        )
      )
      .returning({ id: webhookEvents.id });

    if (!completedEvent) {
      throw new Error(
        'Resend webhook processing lease ownership was lost before completion'
      );
    }

    return NextResponse.json({ received: true }, { headers: NO_STORE_HEADERS });
  } catch (cause) {
    const error = privateEvent
      ? new Error('OTP webhook processing failed')
      : cause;
    if (eventId && webhookRecordId && leaseStartedAt) {
      // Dead letter the failure and release only this worker's lease. If a
      // newer worker reclaimed an expired lease, its ownership is untouched.
      try {
        await db
          .update(webhookEvents)
          .set({
            error: (error instanceof Error
              ? error.message
              : String(error)
            ).slice(0, 1000),
            processedAt: null,
          })
          .where(
            and(
              eq(webhookEvents.id, webhookRecordId),
              eq(webhookEvents.provider, 'resend'),
              eq(webhookEvents.eventId, eventId),
              eq(webhookEvents.processed, false),
              eq(webhookEvents.processedAt, leaseStartedAt)
            )
          );
      } catch {
        // The critical capture below still fires.
      }
    }
    await captureCriticalError('Resend webhook processing failed', error, {
      route: '/api/webhooks/resend',
      eventId,
    });
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// Only allow POST requests (webhooks)
export async function GET() {
  return NextResponse.json(
    { error: 'Method not allowed' },
    { status: 405, headers: NO_STORE_HEADERS }
  );
}
