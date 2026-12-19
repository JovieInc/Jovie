import 'server-only';

import { approvalQueue } from '@/lib/approvals/queue.server';
import { OVIE_FOUNDER_QUEUE } from '@/lib/approvals/queue-types';
import { captureError } from '@/lib/error-tracking';
import {
  type SummerCardSubmission,
  submitSummerCard,
} from './summer-cards.server';

export {
  decideSummerCard,
  getSummerCard,
  getSummerCardApprovalEvidence,
} from './summer-cards.server';

/**
 * File a Summer card and open it in the founder inbox at once, not on the
 * next Inbox read: most cards settle within minutes, often before anyone
 * reads. Every producer files through here (a source guard enforces it) and
 * reads its cards back through the re-exports above, so producers keep one
 * operator edge; the card store stays below the queue, whose Summer producer
 * reads it. A failed
 * push leaves the card filed and the read-time refill as the backstop.
 */
export async function fileSummerCard(
  ...args: Parameters<typeof submitSummerCard>
): Promise<SummerCardSubmission> {
  const result = await submitSummerCard(...args);
  if (result.outcome !== 'created') return result;
  try {
    await approvalQueue.refill(OVIE_FOUNDER_QUEUE, { force: true });
  } catch (error) {
    await captureError('Summer card inbox sync failed', error, {
      cardId: result.card.id,
    });
  }
  return result;
}
