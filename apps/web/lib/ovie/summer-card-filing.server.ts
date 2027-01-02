import 'server-only';

import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { ApprovalClose } from '@/lib/approvals/queue';
import { approvalQueue } from '@/lib/approvals/queue.server';
import { OVIE_FOUNDER_QUEUE } from '@/lib/approvals/queue-types';
import { assertCustomerVoiceFloor } from '@/lib/copy/outbound-floor';
import { runAfterResponse } from '@/lib/customer-voice/after-response';
import {
  CUSTOMER_VOICE_REPLY_MAX_REVISION,
  customerVoiceReplyApprovalKey,
  feedbackIdFromCustomerVoiceReplyKey,
  isCustomerVoiceReplyApprovalKey,
} from '@/lib/customer-voice/approval-key';
import type { CustomerVoiceContext } from '@/lib/customer-voice/record.server';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { captureError } from '@/lib/error-tracking';
import { summerCardId } from './summer-card-digest';
import type { SummerCard } from './summer-cards';
import { summerCardInputSchema } from './summer-cards';
import {
  applySummerCardDefaults as applyCardDefaults,
  decideSummerCard as decideCard,
  getSummerCard,
  getSummerCardApprovalEvidence,
  listSummerCards,
  type SummerCardSubmission,
  submitSummerCard,
  supersedeSummerCard as supersedeCard,
} from './summer-cards.server';

export {
  getSummerCard,
  getSummerCardApprovalEvidence,
} from './summer-cards.server';

/** Who closes an inbox item when its Summer card settled outside the inbox. */
export const SUMMER_CARD_SYNC_ACTOR = 'system:summer-card-sync';

/** Closes the prior pending card when a founder edits the outbound draft body. */
export const CUSTOMER_VOICE_DRAFT_REVISE_ACTOR =
  'system:customer-voice-draft-revise';

/**
 * How the inbox item closes for a card that settled outside the inbox. A
 * founder answer recorded on the card closes the item with that answer. A
 * default, fleet or superseded close, or a card that is gone, closes it with
 * no answer (`cancel`), so the inbox never shows the founder deciding.
 */
export function summerItemClose(
  card: SummerCard | null
): Omit<ApprovalClose, 'decidedAt'> | null {
  if (card?.status === 'pending') return null;
  const audit = {
    decidedBy: SUMMER_CARD_SYNC_ACTOR,
    content: null,
    note: card?.comment ?? null,
    traceparent: null,
  };
  if (card?.resolution === 'founder') {
    return {
      state: 'decided',
      decision: card.status === 'approved' ? 'approve' : 'reject',
      decidedVia: 'web',
      audit,
    };
  }
  return {
    state: 'expired',
    decision: null,
    decidedVia: card ? 'default' : null,
    audit,
  };
}

/** Close the inbox item of a settled card; true when an open item closed. */
async function closeSummerItem(
  cardId: string,
  card: SummerCard | null
): Promise<boolean> {
  const close = summerItemClose(card);
  if (!close) return false;
  const closed = await approvalQueue.closeForSource({
    identity: OVIE_FOUNDER_QUEUE,
    source: 'summer',
    sourceRef: cardId,
    close,
    respectLease: card?.resolution === 'founder',
  });
  return closed !== null;
}

/** The card is already settled; a failed close is left to the reconcile. */
async function syncSummerItem(cardId: string, card?: SummerCard | null) {
  try {
    await closeSummerItem(
      cardId,
      card === undefined ? await getSummerCard(cardId) : card
    );
  } catch (error) {
    await captureError('Summer card inbox close failed', error, { cardId });
  }
}

/**
 * File a Summer card and open it in the founder inbox at once, not on the
 * next Inbox read: most cards settle within minutes, often before anyone
 * reads. Every producer files through here (a source guard enforces it) and
 * reads its cards back through the re-exports above, so producers keep one
 * operator edge; the card store stays below the queue, whose Summer producer
 * reads it. The push runs after the response: it reads Linear, and a new
 * artist's sign-up files a card, so an outage there must not hold them
 * (JOV-17307). A failed push leaves the card filed and the read-time refill as
 * the backstop.
 */
export async function fileSummerCard(
  ...args: Parameters<typeof submitSummerCard>
): Promise<SummerCardSubmission> {
  const result = await submitSummerCard(...args);
  if (result.outcome !== 'created' && result.outcome !== 'revised') {
    return result;
  }
  const cardId = result.card.id;
  runAfterResponse(async () => {
    try {
      await approvalQueue.refill(OVIE_FOUNDER_QUEUE, { force: true });
    } catch (error) {
      await captureError('Summer card inbox sync failed', error, { cardId });
    }
  });
  return result;
}

/**
 * Every way a card settles outside the inbox goes through these wrappers (a
 * source guard enforces it), so its inbox item closes with the card. The
 * inbox's own decide path and the founder's Summer route close the item
 * themselves and use the card store directly.
 */
export async function decideSummerCard(
  ...args: Parameters<typeof decideCard>
): ReturnType<typeof decideCard> {
  const result = await decideCard(...args);
  if (result.outcome !== 'not_found') {
    await syncSummerItem(result.card.id, result.card);
  }
  return result;
}

export async function supersedeSummerCard(
  ...args: Parameters<typeof supersedeCard>
): ReturnType<typeof supersedeCard> {
  const result = await supersedeCard(...args);
  if (result.outcome === 'superseded' || result.outcome === 'already_decided') {
    await syncSummerItem(result.card.id, result.card);
  }
  return result;
}

export async function applySummerCardDefaults(
  ...args: Parameters<typeof applyCardDefaults>
): ReturnType<typeof applyCardDefaults> {
  const result = await applyCardDefaults(...args);
  for (const cardId of result.cardIds) await syncSummerItem(cardId);
  return result;
}

export interface SummerInboxReconcile {
  readonly checked: number;
  readonly closed: number;
  readonly failed: number;
}

/**
 * Backstop for any close the wrappers missed (a failed write, a path from
 * before them): close every open founder-inbox item whose Summer card has
 * already settled or is gone. Runs on the frequent cron, so a stale item
 * closes within one run without waiting for an Inbox read.
 */
export async function reconcileSummerInboxItems(): Promise<SummerInboxReconcile> {
  const open = await approvalQueue.listOpen(OVIE_FOUNDER_QUEUE);
  let checked = 0;
  let closed = 0;
  let failed = 0;
  for (const item of open) {
    if (item.source !== 'summer') continue;
    checked += 1;
    try {
      const card = await getSummerCard(item.sourceRef);
      if (await closeSummerItem(item.sourceRef, card)) closed += 1;
    } catch (error) {
      failed += 1;
      await captureError('Summer inbox reconcile failed', error, {
        cardId: item.sourceRef,
      });
    }
  }
  return { checked, closed, failed };
}

/**
 * The frequent cron's Summer step: apply overdue defaults, then reconcile the
 * inbox. The reconcile runs even when the defaults fail, and the defaults'
 * failure is still reported.
 */
export async function settleSummerCards(now: Date) {
  let defaults: Awaited<ReturnType<typeof applySummerCardDefaults>> | null =
    null;
  let failure: unknown = null;
  try {
    defaults = await applySummerCardDefaults(now);
  } catch (error) {
    failure = error;
  }
  const inbox = await reconcileSummerInboxItems();
  if (failure !== null || defaults === null) throw failure;
  return { ...defaults, inbox };
}

function readCustomerVoiceContext(raw: unknown): CustomerVoiceContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = (raw as { customerVoice?: unknown }).customerVoice;
  if (!value || typeof value !== 'object') return null;
  return value as CustomerVoiceContext;
}

async function readCustomerVoiceFeedbackItem(id: string) {
  const [item] = await db
    .select({ id: feedbackItems.id, context: feedbackItems.context })
    .from(feedbackItems)
    .where(eq(feedbackItems.id, id))
    .limit(1);
  return item;
}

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

/** First unused filing identity for this item and exact draft. Rejected keys stay dead. */
export async function unusedCustomerVoiceReplyApprovalKey(
  feedbackId: string,
  draftSha256: string
): Promise<string | null> {
  for (
    let revision = 0;
    revision <= CUSTOMER_VOICE_REPLY_MAX_REVISION;
    revision += 1
  ) {
    const key = customerVoiceReplyApprovalKey(
      feedbackId,
      draftSha256,
      revision
    );
    if (!(await getSummerCard(summerCardId(key)))) return key;
  }
  return null;
}

async function pendingCustomerVoiceReplyCards(feedbackItemId: string) {
  const cards = await listSummerCards({ status: 'pending', limit: 100 });
  return cards.filter(card => {
    if (card.kind !== 'outbound' || card.product !== 'jov') return false;
    if (!isCustomerVoiceReplyApprovalKey(card.idempotencyKey)) return false;
    return (
      feedbackIdFromCustomerVoiceReplyKey(card.idempotencyKey) ===
      feedbackItemId
    );
  });
}

export async function findPendingCustomerVoiceReplyCard(
  feedbackItemId: string
) {
  return (await pendingCustomerVoiceReplyCards(feedbackItemId))[0] ?? null;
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
  const evidence =
    card.status === 'rejected'
      ? await getSummerCardApprovalEvidence(cardId)
      : null;
  const reviseRejected =
    card.status === 'rejected' &&
    evidence?.decidedBy === CUSTOMER_VOICE_DRAFT_REVISE_ACTOR;
  if (
    (card.status !== 'pending' && !reviseRejected) ||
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
  const item = await readCustomerVoiceFeedbackItem(feedbackId);
  if (!item) return { status: 'refused', code: 'not_found', httpStatus: 404 };
  const context = readCustomerVoiceContext(item.context);
  if (!context?.replyTo || context.replyTo !== card.recipient) {
    return { status: 'refused', code: 'approval_invalid', httpStatus: 403 };
  }
  if (context.stages?.sent) {
    return { status: 'refused', code: 'already_sent', httpStatus: 409 };
  }
  if (card.status === 'pending' && card.body === trimmed) {
    return { status: 'revised', httpStatus: 200 };
  }
  const livePending = await pendingCustomerVoiceReplyCards(feedbackId);
  const alreadyFiled = livePending.find(
    pending => pending.body === trimmed && pending.recipient === card.recipient
  );
  if (alreadyFiled) {
    await rejectSupersededCustomerVoiceDrafts(
      livePending.filter(pending => pending.id !== alreadyFiled.id),
      now
    );
    return { status: 'revised', httpStatus: 200 };
  }
  const nextApprovalKey = await unusedCustomerVoiceReplyApprovalKey(
    feedbackId,
    createHash('sha256').update(trimmed).digest('hex')
  );
  if (!nextApprovalKey || nextApprovalKey === card.idempotencyKey) {
    return { status: 'refused', code: 'busy_retry', httpStatus: 409 };
  }
  const input = customerReplySummerCardInput(
    nextApprovalKey,
    trimmed,
    card.recipient
  );
  // File the replacement first so a failed insert leaves the old pending card.
  const filed = await fileSummerCard(input, now);
  if (filed.outcome !== 'created') {
    return { status: 'refused', code: 'busy_retry', httpStatus: 409 };
  }
  await rejectSupersededCustomerVoiceDrafts(livePending, now);
  return { status: 'revised', httpStatus: 200 };
}

async function rejectSupersededCustomerVoiceDrafts(
  cards: readonly SummerCard[],
  now: Date
) {
  for (const card of cards) {
    if (card.status !== 'pending') continue;
    await decideSummerCard(
      {
        id: card.id,
        decision: 'reject',
        comment:
          'Draft superseded by a founder edit before approval. No reply was sent.',
        decidedBy: CUSTOMER_VOICE_DRAFT_REVISE_ACTOR,
        resolution: 'default',
      },
      now
    );
  }
}
