/**
 * Resend Inbound Webhook Handler
 *
 * Receives inbound emails sent to *@jovie.fm addresses.
 * Resend's inbound webhooks send metadata only (from, to, subject, messageId).
 * Full email body and attachments must be fetched via the Resend Received Emails API.
 *
 * Flow:
 * 1. Verify webhook signature (SVix)
 * 2. Parse recipient → look up artist by username (local part of email)
 * 3. Fetch full email content via Resend API
 * 4. Store in inbound_emails table
 * 5. Thread assignment (In-Reply-To/References headers, fallback to sender+subject)
 * 6. AI classification (inline, ~200ms)
 * 7. Notify artist of new email
 *
 * Error handling:
 * - Invalid signature → 401
 * - Unknown username → 200 (acknowledge, log)
 * - DB write failure → 500 (Resend retries)
 * - AI classification failure → thread shows as "uncategorized"
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql as drizzleSql, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { isAutomatedEmail } from '@/lib/customer-voice/classify';
import {
  CUSTOMER_VOICE_EMAIL_LOCAL_PARTS,
  captureInboundSupportEmail,
} from '@/lib/customer-voice/inbound-email.server';
import { db } from '@/lib/db';
import { emailThreads, inboundEmails } from '@/lib/db/schema/inbox';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { env } from '@/lib/env-server';
import { captureCriticalError, captureWarning } from '@/lib/error-tracking';
import { stripHtmlToText } from '@/lib/html/sanitize';
import { ServerFetchTimeoutError, serverFetch } from '@/lib/http/server-fetch';
import { classifyEmail } from '@/lib/inbox/classifier';
import { normalizeSubject } from '@/lib/inbox/constants';
import { findThread } from '@/lib/inbox/threading';
import { decodeBase64WebhookSecret } from '@/lib/security/webhook-secret-encoding';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

interface InboundArtist {
  id: string;
  displayName: string | null;
  username: string | null;
  genres: string[] | null;
}

async function processInboundEmail(
  data: ResendInboundEvent['data'],
  artist: InboundArtist,
  recipientEmail: string
): Promise<void> {
  const fullEmail = await fetchFullEmail(data.email_id);

  const existingThreadId = await findThread({
    creatorProfileId: artist.id,
    inReplyTo: fullEmail?.headers?.['in-reply-to'] ?? null,
    references: parseReferences(fullEmail?.headers?.references),
    fromEmail: data.from,
    subject: data.subject ?? null,
  });

  let threadId: string;

  if (existingThreadId) {
    threadId = existingThreadId;
    await db
      .update(emailThreads)
      .set({
        latestMessageAt: new Date(),
        messageCount: drizzleSql`${emailThreads.messageCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(emailThreads.id, existingThreadId));
  } else {
    const [newThread] = await db
      .insert(emailThreads)
      .values({
        creatorProfileId: artist.id,
        subject: normalizeSubject(data.subject),
        status: 'pending_review',
      })
      .returning({ id: emailThreads.id });

    threadId = newThread!.id;
  }

  await db.insert(inboundEmails).values({
    creatorProfileId: artist.id,
    threadId,
    messageId: data.message_id ?? null,
    inReplyTo: fullEmail?.headers?.['in-reply-to'] ?? null,
    references: parseReferences(fullEmail?.headers?.references),
    fromEmail: data.from,
    fromName: data.from_name ?? null,
    toEmail: recipientEmail,
    ccEmails: data.cc ?? [],
    subject: data.subject ?? null,
    bodyText: fullEmail?.text ?? null,
    bodyHtml: fullEmail?.html ?? null,
    strippedText: fullEmail?.stripped_text ?? null,
    rawHeaders: fullEmail?.headers ?? null,
    resendEmailId: data.email_id,
  });

  if (!existingThreadId) {
    const classification = await classifyEmail({
      fromEmail: data.from,
      fromName: data.from_name ?? null,
      subject: data.subject ?? null,
      bodyText: fullEmail?.text ?? null,
      artistName: artist.displayName ?? artist.username ?? 'Artist',
      artistGenres: artist.genres,
      sessionId: threadId,
    });

    if (classification) {
      await db
        .update(emailThreads)
        .set({
          suggestedCategory: classification.category,
          suggestedTerritory: classification.territory,
          categoryConfidence: classification.confidence,
          priority: classification.priority,
          aiSummary: classification.summary,
          aiExtractedData: classification.extractedData,
          updatedAt: new Date(),
        })
        .where(eq(emailThreads.id, threadId));
    }
  }
}

/**
 * Verify webhook signature, returning an error response if verification fails.
 *
 * Fail closed in ALL environments when the secret is absent. Previously this
 * helper allowed unauthenticated requests through in non-production
 * environments, which created an unauthenticated write path to the artist
 * email database on staging/preview deploys.
 */
async function verifyWebhookSignature(
  req: NextRequest,
  rawBody: string
): Promise<NextResponse | null> {
  const svixTimestamp = req.headers.get('svix-timestamp');
  const svixSignature = req.headers.get('svix-signature');
  const webhookSecret = env.RESEND_INBOUND_WEBHOOK_SECRET;

  if (!webhookSecret) {
    logger.error('RESEND_INBOUND_WEBHOOK_SECRET not configured');
    await captureCriticalError(
      'Inbound mail webhook is not configured',
      new Error('Missing inbound webhook configuration'),
      { route: '/api/webhooks/resend-inbound' }
    );
    return NextResponse.json(
      { error: 'Webhook not configured' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!svixSignature || !svixTimestamp) {
    logger.warn('Inbound webhook missing required signature headers');
    return NextResponse.json(
      { error: 'Missing signature headers' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!verifySignature(rawBody, svixSignature, svixTimestamp, webhookSecret)) {
    logger.warn('Inbound webhook signature verification failed');
    return NextResponse.json(
      { error: 'Invalid signature' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  return null;
}

/**
 * POST handler for Resend inbound email webhooks.
 */
export async function POST(req: NextRequest) {
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json(
      { error: 'Bad request' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Verify webhook signature
  const signatureError = await verifyWebhookSignature(req, rawBody);
  if (signatureError) return signatureError;

  let payload: ResendInboundEvent;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // The proof reads received mail directly. Never route a leased code
  // into an artist inbox or a customer support conversation.
  if (
    payload.type !== 'email.received' ||
    payload.data.to?.some(recipient =>
      /^signup\+synthetic-canary-(?<lease>[a-f0-9]{20})@(?:inbound|notify)\.jov\.ie$/iu.test(
        recipient
      )
    )
  ) {
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  const data = payload.data;

  // Extract username from recipient email (local part before @)
  const supportRecipient = [...(data.to ?? []), ...(data.cc ?? [])].find(
    address => address.split(/[+@]/u, 1)[0]?.toLowerCase() === 'support'
  );
  const recipientEmail = supportRecipient ?? data.to?.[0];
  if (!recipientEmail) {
    logger.warn('Inbound email with no recipient', { emailId: data.email_id });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  // Plus-addressing (`artist+tag@`) delivers to the artist's inbox; the tag
  // is kept on `toEmail`. The JOV-9779 release-email canary relies on this.
  const [localPart] = recipientEmail.split('@');
  const [username] = (localPart ?? '').split('+');
  if (!username) {
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  // Mail to Jovie itself (support@, help@, ...) is customer voice: it goes to
  // Tim through Summer with a drafted reply. These local parts are reserved
  // usernames, so no artist inbox can collide with them.
  if (CUSTOMER_VOICE_EMAIL_LOCAL_PARTS.has(username.toLowerCase())) {
    const support = username.toLowerCase() === 'support';
    const full = await fetchFullEmail(data.email_id);
    if (support && !full) return supportCaptureFailed(data.email_id, 'fetch');
    const automated = isAutomatedEmail({
      from: data.from,
      subject: data.subject ?? null,
      headers: full?.headers ?? null,
    });
    if (automated && !support) {
      logger.info('Inbound support email skipped as automated', {
        emailId: data.email_id,
      });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }
    const captured = await captureInboundSupportEmail({
      from: data.from,
      fromName: data.from_name ?? null,
      subject: data.subject ?? null,
      messageId: data.message_id ?? full?.headers?.['message-id'] ?? null,
      text:
        full?.stripped_text?.trim() ||
        full?.text?.trim() ||
        (support && full?.html ? stripHtmlToText(full.html).trim() : '') ||
        data.subject?.trim() ||
        (support
          ? 'This email has no plain-text body. See the original message in the support mailbox.'
          : ''),
      localPart: username.toLowerCase(),
      ...(support
        ? { supportReceiptId: data.email_id, supportAutomated: automated }
        : {}),
    });
    if (support && !captured)
      return supportCaptureFailed(data.email_id, 'capture');
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  // Look up artist by username
  const profile = await db
    .select({
      id: creatorProfiles.id,
      displayName: creatorProfiles.displayName,
      username: creatorProfiles.username,
      genres: creatorProfiles.genres,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.username, username.toLowerCase()))
    .limit(1);

  if (!profile[0]) {
    logger.info('Inbound email to unknown username', {
      username,
      emailId: data.email_id,
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  }

  const artist = profile[0];

  try {
    await processInboundEmail(data, artist, recipientEmail);

    logger.info('Inbound email processed', {
      emailId: data.email_id,
    });

    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch {
    logger.error('Inbound email processing failed', {
      emailId: data.email_id,
    });
    await captureCriticalError(
      'Resend inbound webhook processing failed',
      new Error('Inbound mail could not be stored'),
      { route: '/api/webhooks/resend-inbound', emailId: data.email_id }
    );

    // Return 500 so Resend retries
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface ResendInboundEvent {
  type: string;
  data: {
    email_id: string;
    from: string;
    from_name?: string;
    to?: string[];
    cc?: string[];
    subject?: string;
    message_id?: string;
  };
}

interface ResendFullEmail {
  text?: string;
  html?: string;
  stripped_text?: string;
  headers?: Record<string, string>;
}

/**
 * Fetch full email content from Resend's Received Emails API.
 * Returns null if the fetch fails (email will be stored without body).
 */
async function fetchFullEmail(
  emailId: string
): Promise<ResendFullEmail | null> {
  // Received bodies need a read-capable key; the sending key is send-only in
  // production. Received mail lives under /emails/receiving (JOV-9779).
  const apiKey = env.RESEND_RECEIVING_API_KEY ?? env.RESEND_API_KEY;
  if (!apiKey) {
    logger.warn('No Resend key configured for full email fetch', {
      emailId,
    });
    return null;
  }

  try {
    const response = await serverFetch(
      `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        timeoutMs: 10_000,
        context: 'Resend received email fetch',
        retry: {
          maxRetries: 1,
          baseDelayMs: 300,
        },
      }
    );

    if (!response.ok) {
      logger.warn('Failed to fetch full email from Resend', {
        emailId,
        status: response.status,
      });
      return null;
    }

    return await response.json();
  } catch (error) {
    void captureWarning('Resend inbound fetch failed', undefined, {
      route: '/api/webhooks/resend-inbound',
    });

    if (error instanceof ServerFetchTimeoutError) {
      logger.warn('Timed out fetching full email from Resend', {
        emailId,
        timeoutMs: error.timeoutMs,
      });
      return null;
    }

    logger.warn('Error fetching full email from Resend', {
      emailId,
    });
    return null;
  }
}

async function supportCaptureFailed(
  emailId: string,
  stage: 'fetch' | 'capture'
) {
  await captureCriticalError(
    'Support mail did not reach the Ovie inbox',
    new Error('Support mail must be retried'),
    { emailId, stage }
  );
  return NextResponse.json(
    { error: 'Support mail temporarily unavailable' },
    { status: 503, headers: NO_STORE_HEADERS }
  );
}

function parseReferences(refs: string | undefined | null): string[] {
  if (!refs) return [];
  return refs.split(/\s+/).filter(Boolean);
}

function verifySignature(
  payload: string,
  signature: string,
  timestamp: string,
  secret: string
): boolean {
  try {
    const timestampMs = Number(timestamp) * 1000;
    if (
      Number.isNaN(timestampMs) ||
      Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000
    ) {
      return false;
    }

    const signatures = signature.split(' ');
    const signedContent = `${timestamp}.${payload}`;
    // base64 decoding never throws, so a non-canonical secret must be
    // refused rather than quietly signing with a degenerate key.
    const secretBytes = decodeBase64WebhookSecret(secret);
    if (!secretBytes) {
      return false;
    }
    const expectedSignature = createHmac('sha256', secretBytes)
      .update(signedContent)
      .digest('base64');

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
