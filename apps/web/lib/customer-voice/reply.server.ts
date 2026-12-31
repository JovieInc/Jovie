import 'server-only';

import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { assertCustomerVoiceFloor } from '@/lib/copy/outbound-floor';
import {
  customerVoiceReplyApprovalKey,
  feedbackIdFromCustomerVoiceReplyKey,
  isCustomerVoiceReplyApprovalKey,
  CUSTOMER_VOICE_REPLY_PURPOSE as REPLY_PURPOSE,
} from '@/lib/customer-voice/approval-key';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { sendStreamEmail } from '@/lib/email/gateway';
import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  fileSummerCard,
  getSummerCardApprovalEvidence,
} from '@/lib/ovie/summer-card-filing.server';
import { summerCardInputSchema } from '@/lib/ovie/summer-cards';
import { getSummerCard, listSummerCards } from '@/lib/ovie/summer-cards.server';
import {
  type CustomerVoiceContext,
  recordCustomerVoiceStage,
} from './record.server';

const APPROVAL_CONSUMPTION_SCHEMA =
  'jovie.customer-voice-reply-approval-consumption/v1' as const;
/**
 * Summer signs drafted replies with this line (SUPPORT_SIGN_OFF in summer-config). Mail signed by
 * Chloe, our AI agent, goes out as Chloe; only words Tim wrote himself go out from his address.
 */
const CHLOE_SIGNATURE = /^Support Agent @ Jovie, not a person$/mu;
const OVIE_DECIDER_SCHEMA = z.union([z.string().email(), z.string().uuid()]);

export async function fileSupportMailCard(
  id: string,
  text: string,
  reminder = false
): Promise<void> {
  const result = await fileSummerCard({
    idempotencyKey: `support-mail-${reminder ? 'reminder-' : ''}${id}`,
    kind: 'decision',
    product: 'jov',
    title: reminder ? 'Support email is still unanswered' : 'New support email',
    body: text,
    recommendation: 'Review the message. Approve any reply separately.',
    defaultIfSilent: 'No reply is sent.',
    defaultDecision: 'none',
    decideBy: null,
    recipient: null,
    amountUsd: null,
    preflightReceiptId: null,
    evidence: [],
    facts: [`Support message ${id}`],
  });
  if (result.outcome === 'conflict') {
    throw new Error('Support inbox card did not match the recorded message');
  }
}

export const customerReplySchema = z
  .object({
    text: z.string().trim().min(2).max(4000),
    draftSha256: z.string().regex(/^[0-9a-f]{64}$/u),
    approvedAt: z.string().datetime(),
    /** Deterministic idempotency key of the exact outbound Summer card. */
    approvalKey: z.string().min(8).max(128),
  })
  .strict();
export type CustomerReplyInput = z.infer<typeof customerReplySchema>;

export const prepareCustomerReplySchema = z
  .object({
    action: z.literal('prepare'),
    text: customerReplySchema.shape.text,
  })
  .strict();

export type CustomerReplyResult =
  | { status: 'sent'; sentAt: string }
  | {
      status: 'refused';
      code:
        | 'not_found'
        | 'not_customer_voice'
        | 'no_reply_address'
        | 'already_sent'
        | 'draft_mismatch'
        | 'approval_invalid'
        | 'approval_expired'
        | 'approval_consumed'
        | 'send_failed';
      httpStatus: number;
    };

function readContext(raw: unknown): CustomerVoiceContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = (raw as { customerVoice?: unknown }).customerVoice;
  if (!value || typeof value !== 'object') return null;
  return value as CustomerVoiceContext;
}

function replySubject(subject: string | null): string {
  if (!subject) return 'Re: your note to Jovie';
  return /^re:/iu.test(subject) ? subject : `Re: ${subject}`;
}

export { customerVoiceReplyApprovalKey } from '@/lib/customer-voice/approval-key';

function sameInstant(left: string, right: string): boolean {
  const leftMs = Date.parse(left);
  const rightMs = Date.parse(right);
  return (
    Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs === rightMs
  );
}

async function readFeedbackItem(id: string) {
  const [item] = await db
    .select({ id: feedbackItems.id, context: feedbackItems.context })
    .from(feedbackItems)
    .where(eq(feedbackItems.id, id))
    .limit(1);
  return item;
}

type PrepareReplyResult =
  | { status: 'approval_required'; httpStatus: 202 }
  | {
      status: 'approved';
      approvalKey: string;
      approvedAt: string;
      httpStatus: 200;
    }
  | { status: 'refused'; code: string; httpStatus: number };

function customerReplySummerCardInput(
  idempotencyKey: string,
  text: string,
  recipient: string
) {
  return summerCardInputSchema.parse({
    idempotencyKey,
    kind: 'outbound',
    product: 'jov',
    title: 'Send this reply to the customer?',
    body: text,
    recommendation: 'Send this exact reply to the original sender.',
    defaultIfSilent: 'Keep the draft unsent.',
    recipient,
  });
}

async function findPendingCustomerReplyCard(feedbackItemId: string) {
  const cards = await listSummerCards({ status: 'pending', limit: 100 });
  return (
    cards.find(card => {
      if (card.kind !== 'outbound' || card.product !== 'jov') return false;
      if (!isCustomerVoiceReplyApprovalKey(card.idempotencyKey)) return false;
      return (
        feedbackIdFromCustomerVoiceReplyKey(card.idempotencyKey) ===
        feedbackItemId
      );
    }) ?? null
  );
}

export type ReviseCustomerVoiceReplyResult =
  | { status: 'revised'; httpStatus: 200 }
  | { status: 'refused'; code: string; httpStatus: number };

/** Rewrite the draft body on a still-pending customer-voice-reply outbound card. */
export async function reviseCustomerVoiceReplySummerCard(
  cardId: string,
  text: string,
  now = new Date()
): Promise<ReviseCustomerVoiceReplyResult> {
  const trimmed = text.trim();
  if (trimmed.length < 2) {
    return { status: 'refused', code: 'invalid_body', httpStatus: 422 };
  }
  assertCustomerVoiceFloor(trimmed, `customer-voice-reply:${cardId}`);
  const card = await getSummerCard(cardId);
  if (!card) return { status: 'refused', code: 'not_found', httpStatus: 404 };
  if (
    card.status !== 'pending' ||
    card.kind !== 'outbound' ||
    !isCustomerVoiceReplyApprovalKey(card.idempotencyKey) ||
    !card.recipient
  ) {
    return { status: 'refused', code: 'not_editable', httpStatus: 409 };
  }
  const feedbackId = feedbackIdFromCustomerVoiceReplyKey(card.idempotencyKey);
  if (!feedbackId) {
    return { status: 'refused', code: 'not_editable', httpStatus: 409 };
  }
  const item = await readFeedbackItem(feedbackId);
  if (!item) return { status: 'refused', code: 'not_found', httpStatus: 404 };
  const context = readContext(item.context);
  if (!context?.replyTo || context.replyTo !== card.recipient) {
    return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
  }
  if (context.stages?.sent) {
    return { status: 'refused', code: 'already_sent', httpStatus: 409 };
  }
  if (card.body === trimmed) {
    return { status: 'revised', httpStatus: 200 };
  }
  const input = customerReplySummerCardInput(
    card.idempotencyKey,
    trimmed,
    card.recipient
  );
  const result = await fileSummerCard(input, now, { revisePending: true });
  if (result.outcome === 'revised' || result.outcome === 'replayed') {
    return { status: 'revised', httpStatus: 200 };
  }
  return { status: 'refused', code: 'busy_retry', httpStatus: 409 };
}

/** Prepare one pending card from the canonical recipient. This path never sends mail. */
export async function prepareCustomerReply(
  id: string,
  text: string,
  now = new Date()
): Promise<PrepareReplyResult> {
  const item = await readFeedbackItem(id);
  if (!item) return { status: 'refused', code: 'not_found', httpStatus: 404 };
  const context = readContext(item.context);
  if (!context?.replyTo)
    return { status: 'refused', code: 'no_reply_address', httpStatus: 422 };
  if (context.stages?.sent)
    return { status: 'refused', code: 'already_sent', httpStatus: 409 };

  const approvalKey = customerVoiceReplyApprovalKey(
    id,
    createHash('sha256').update(text).digest('hex')
  );
  const existing = await getSummerCardApprovalEvidence(
    summerCardId(approvalKey)
  );
  if (existing) {
    if (
      existing.kind !== 'outbound' ||
      existing.product !== 'jov' ||
      existing.body !== text ||
      existing.recipient !== context.replyTo ||
      existing.idempotencyKey !== approvalKey
    ) {
      return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
    }
    if (!(Date.parse(existing.decideBy) > now.getTime())) {
      return { status: 'refused', code: 'approval_expired', httpStatus: 410 };
    }
    if (existing.status === 'pending')
      return { status: 'approval_required', httpStatus: 202 };
    if (
      existing.status === 'approved' &&
      existing.resolution === 'founder' &&
      existing.decidedAt &&
      OVIE_DECIDER_SCHEMA.safeParse(existing.decidedBy).success
    ) {
      return {
        status: 'approved',
        approvalKey,
        approvedAt: existing.decidedAt,
        httpStatus: 200,
      };
    }
    return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
  }

  const pendingReply = await findPendingCustomerReplyCard(id);
  if (pendingReply) {
    if (
      pendingReply.body === text &&
      pendingReply.recipient === context.replyTo
    ) {
      return { status: 'approval_required', httpStatus: 202 };
    }
    const revised = await reviseCustomerVoiceReplySummerCard(
      pendingReply.id,
      text,
      now
    );
    return revised.status === 'revised'
      ? { status: 'approval_required', httpStatus: 202 }
      : revised;
  }

  const card = customerReplySummerCardInput(approvalKey, text, context.replyTo);
  const result = await fileSummerCard(card, now);
  return result.outcome === 'conflict'
    ? { status: 'refused', code: 'approval_invalid', httpStatus: 409 }
    : { status: 'approval_required', httpStatus: 202 };
}

/**
 * Send one founder-approved reply. Only to the item's original sender, only
 * once, and only when the text is byte-identical to what Tim approved.
 * Summer cannot choose the recipient.
 */
export async function sendApprovedCustomerReply(
  id: string,
  input: CustomerReplyInput,
  now = new Date()
): Promise<CustomerReplyResult> {
  const item = await readFeedbackItem(id);
  if (!item) return { status: 'refused', code: 'not_found', httpStatus: 404 };
  const context = readContext(item.context);
  if (!context) {
    return { status: 'refused', code: 'not_customer_voice', httpStatus: 422 };
  }
  if (!context.replyTo) {
    return { status: 'refused', code: 'no_reply_address', httpStatus: 422 };
  }
  if (context.stages?.sent) {
    return { status: 'refused', code: 'already_sent', httpStatus: 409 };
  }
  const sha = createHash('sha256').update(input.text).digest('hex');
  if (sha !== input.draftSha256) {
    return { status: 'refused', code: 'draft_mismatch', httpStatus: 422 };
  }

  const expectedApprovalKey = customerVoiceReplyApprovalKey(
    id,
    input.draftSha256
  );
  if (input.approvalKey !== expectedApprovalKey) {
    return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
  }
  const approval = await getSummerCardApprovalEvidence(
    summerCardId(expectedApprovalKey)
  );
  const decidedAt = approval?.decidedAt;
  const expiresAt = approval ? Date.parse(approval.decideBy) : Number.NaN;
  if (
    !approval ||
    approval.idempotencyKey !== expectedApprovalKey ||
    approval.kind !== 'outbound' ||
    approval.product !== 'jov' ||
    approval.status !== 'approved' ||
    approval.resolution !== 'founder' ||
    !OVIE_DECIDER_SCHEMA.safeParse(approval.decidedBy).success ||
    !decidedAt ||
    !sameInstant(decidedAt, input.approvedAt) ||
    Date.parse(decidedAt) > now.getTime() ||
    approval.recipient !== context.replyTo ||
    approval.body !== input.text
  ) {
    return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
  }
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
    return { status: 'refused', code: 'approval_expired', httpStatus: 410 };
  }

  await recordCustomerVoiceStage(id, 'approved', {}, new Date(decidedAt));

  const consumed = await postgresRecordBackend().setIfAbsent(
    `customer-voice-reply-approval:${approval.id}`,
    {
      schema: APPROVAL_CONSUMPTION_SCHEMA,
      approvalId: approval.id,
      feedbackItemId: id,
      purpose: REPLY_PURPOSE,
      draftSha256: input.draftSha256,
      consumedAt: now.toISOString(),
    },
    Math.max(1, Math.ceil((expiresAt - now.getTime()) / 1000))
  );
  if (!consumed) {
    return { status: 'refused', code: 'approval_consumed', httpStatus: 409 };
  }
  const fromChloe = CHLOE_SIGNATURE.test(input.text);
  const result = await sendStreamEmail({
    ...(fromChloe
      ? { stream: 'transactional' as const, fromName: 'Chloe at Jovie' }
      : { stream: 'founder' as const }),
    purpose: REPLY_PURPOSE,
    to: context.replyTo,
    subject: replySubject(context.replySubject),
    text: input.text,
    consent: {
      basis: fromChloe ? 'inbound-reply' : 'existing-relationship',
      evidence: `feedback_item:${id}`,
    },
    idempotencyKey: `${REPLY_PURPOSE}:${id}`,
    ...(context.inReplyTo
      ? {
          headers: {
            'In-Reply-To': context.inReplyTo,
            References: context.inReplyTo,
          },
        }
      : {}),
  });
  if (result.status !== 'sent') {
    return { status: 'refused', code: 'send_failed', httpStatus: 502 };
  }
  const sentAt = new Date();
  await recordCustomerVoiceStage(id, 'sent', {}, sentAt);
  return { status: 'sent', sentAt: sentAt.toISOString() };
}
