import 'server-only';

import type { ApprovalDecidedVia } from '@/lib/approvals/contract';
import { OVIE_FOUNDER_QUEUE, type QueuedApproval } from '@/lib/approvals/queue';
import { approvalQueue } from '@/lib/approvals/queue.server';
import { captureError } from '@/lib/error-tracking';
import { type OvieInbox, projectSummerInbox } from './inbox';
import {
  SUMMER_UNAVAILABLE_ISSUE,
  summerCardsFromQueue,
} from './summer-approval-producer';
import { listSummerCards } from './summer-cards.server';

const ROUTE = '/api/ovie/inbox';

/** Queue items to the Inbox cards, rendered exactly as Summer sends them. */
function projectQueue(
  items: readonly QueuedApproval[],
  issues: readonly string[]
): OvieInbox {
  const result = projectSummerInbox(summerCardsFromQueue(items));
  return { ...result, issues: [...result.issues, ...issues] };
}

/** Without the queue: Summer's pending cards read directly. */
async function readSummerDirect(): Promise<OvieInbox> {
  const [cards] = await Promise.allSettled([
    listSummerCards({ status: 'pending' }),
  ]);
  const result = projectSummerInbox(
    cards.status === 'fulfilled' ? cards.value : []
  );
  return {
    ...result,
    issues: [
      ...result.issues,
      ...(cards.status === 'rejected' ? [SUMMER_UNAVAILABLE_ISSUE] : []),
    ],
  };
}

/**
 * The Inbox is Summer's asks of the founder only, served from the durable
 * approval queue (JOV-16598). A read (focus, Refresh) refills the queue from
 * its producers first, so it never shows empty while Summer has a pending
 * card. If the queue itself can't be reached the Inbox degrades to reading
 * Summer directly instead of failing.
 */
export async function readOvieInbox(): Promise<OvieInbox> {
  try {
    const refill = await approvalQueue.refill(OVIE_FOUNDER_QUEUE, {
      force: true,
    });
    const open = await approvalQueue.listOpen(OVIE_FOUNDER_QUEUE);
    return projectQueue(open, refill.issues);
  } catch (error) {
    await captureError('Ovie approval queue read failed', error, {
      route: ROUTE,
    });
    return readSummerDirect();
  }
}

/**
 * A Summer card was decided through its own route: record the action on the
 * queue (closing the item and refilling once) and return the new Inbox, so
 * the client updates without another read. Null when the queue can't be
 * reached; the decision itself is already recorded and the client refetches.
 */
export async function recordOvieInboxDecision(input: {
  readonly cardId: string;
  readonly decision: 'approve' | 'reject';
  readonly via: ApprovalDecidedVia;
}): Promise<OvieInbox | null> {
  try {
    const outcome = await approvalQueue.recordSourceAction({
      identity: OVIE_FOUNDER_QUEUE,
      source: 'summer',
      sourceRef: input.cardId,
      decision: input.decision,
      via: input.via,
    });
    return outcome.outcome === 'not_found'
      ? null
      : projectQueue(outcome.open, []);
  } catch (error) {
    await captureError('Ovie approval queue action failed', error, {
      route: '/api/ovie/summer-cards/[id]/decision',
    });
    return null;
  }
}

/**
 * Daily backstop for a missed action event (`.claude/rules/event-driven.md`):
 * the same refill path the events take, forced.
 */
export async function refillOvieQueueBackstop() {
  const result = await approvalQueue.refill(OVIE_FOUNDER_QUEUE, {
    force: true,
  });
  if (result.failedSources.length > 0) {
    throw new Error(
      `Approval queue sources unavailable: ${result.failedSources.join(', ')}`
    );
  }
  const open = await approvalQueue.listOpen(OVIE_FOUNDER_QUEUE);
  return { opened: result.opened, closed: result.closed, open: open.length };
}
