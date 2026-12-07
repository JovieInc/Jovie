import { CLAIM_VERIFICATION_CARD_PREFIX } from '@/lib/claim/claim-verification';
import { DESIGN_CANDIDATE_CARD_PREFIX } from './design-candidates';
import { summerCardRevision } from './summer-card-digest';
import { isFreshSummerBuyerScreenshot, type SummerCard } from './summer-cards';

/** The first native decision lane is limited to ordinary taste reviews. */
export function supportsNativeSummerDecision(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const { kind, idempotencyKey } = value as Partial<SummerCard>;
  return (
    kind === 'taste' &&
    typeof idempotencyKey === 'string' &&
    !idempotencyKey.startsWith(CLAIM_VERIFICATION_CARD_PREFIX) &&
    !idempotencyKey.startsWith(DESIGN_CANDIDATE_CARD_PREFIX)
  );
}

export type NativeSummerCardDecision =
  | { readonly outcome: 'recorded'; readonly duplicate: boolean }
  | { readonly outcome: 'conflict' | 'closed' | 'unsupported' };

export function checkNativeSummerCardRevision(
  card: SummerCard,
  revision: string,
  now: Date
): 'current' | 'closed' | 'conflict' {
  const deadline = Date.parse(card.decideBy);
  if (
    !Number.isFinite(deadline) ||
    deadline <= now.getTime() ||
    (card.buyerScreenshot &&
      !isFreshSummerBuyerScreenshot(card.buyerScreenshot, now))
  ) {
    return 'closed';
  }
  return summerCardRevision(card) === revision ? 'current' : 'conflict';
}

export function replayNativeSummerDecision(
  card:
    | (Pick<SummerCard, 'status'> & {
        readonly nativeDecisionRevision?: string;
      })
    | null,
  input: { readonly revision: string; readonly decision: 'approve' | 'reject' }
): NativeSummerCardDecision {
  if (!card) return { outcome: 'closed' };
  if (card.status === 'pending') return { outcome: 'conflict' };
  if (card.nativeDecisionRevision === undefined) return { outcome: 'closed' };
  const expectedStatus = input.decision === 'approve' ? 'approved' : 'rejected';
  return card.nativeDecisionRevision === input.revision &&
    card.status === expectedStatus
    ? { outcome: 'recorded', duplicate: true }
    : { outcome: 'conflict' };
}
