import { createHash } from 'node:crypto';
import type { ApprovalRisk } from '@/lib/approvals/contract';
import type { ProducedApproval, QueuedApproval } from '@/lib/approvals/queue';
import { summerCardDefault, summerCardFacts } from './inbox';
import type { SummerCard } from './summer-cards';

/** Same words the Inbox showed before the queue when Summer can't be read. */
export const SUMMER_UNAVAILABLE_ISSUE =
  'Company decisions could not be loaded. Retry to check this source.';

/** Derived on the server from the card (contract invariant 2). */
export function summerCardRisk(card: Pick<SummerCard, 'kind'>): ApprovalRisk {
  if (card.kind === 'spend') return 'spend';
  if (card.kind === 'outbound') return 'outbound';
  return 'low';
}

/** Any change to the stored card (feedback, deadline) is a new revision. */
export function summerCardRevision(card: SummerCard): string {
  return createHash('sha256')
    .update(JSON.stringify(card))
    .digest('hex')
    .slice(0, 32);
}

/** A pending Summer card as a queue ask; the card itself is the payload. */
export function summerCardApproval(card: SummerCard): ProducedApproval {
  const fallback = summerCardDefault(card);
  return {
    sourceRef: card.id,
    revision: summerCardRevision(card),
    title: card.title,
    recommendation: card.recommendation,
    facts: summerCardFacts(card),
    risk: summerCardRisk(card),
    screenshotUrl: null,
    decisionDefault: fallback
      ? {
          decision: fallback.decision,
          summary: fallback.summary,
          deadline: fallback.deadline,
        }
      : null,
    rank: card.kind === 'spend' || card.kind === 'outbound' ? 1 : 2,
    createdAt: card.createdAt,
    payload: card,
  };
}

function isSummerCard(payload: unknown): payload is SummerCard {
  if (!payload || typeof payload !== 'object') return false;
  const card = payload as Partial<SummerCard>;
  return (
    typeof card.id === 'string' &&
    typeof card.title === 'string' &&
    card.status === 'pending'
  );
}

/** The Summer cards the queue holds open, ready for `projectSummerInbox`. */
export function summerCardsFromQueue(
  items: readonly QueuedApproval[]
): SummerCard[] {
  return items.flatMap(item =>
    item.source === 'summer' && isSummerCard(item.payload)
      ? [item.payload]
      : []
  );
}
