import 'server-only';

import type { ApprovalClose } from '@/lib/approvals/queue';
import { approvalQueue } from '@/lib/approvals/queue.server';
import { OVIE_FOUNDER_QUEUE } from '@/lib/approvals/queue-types';
import { runAfterResponse } from '@/lib/customer-voice/after-response';
import { captureError } from '@/lib/error-tracking';
import type { SummerCard } from './summer-cards';
import {
  applySummerCardDefaults as applyCardDefaults,
  decideSummerCard as decideCard,
  getSummerCard,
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
