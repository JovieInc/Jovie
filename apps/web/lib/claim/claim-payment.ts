import {
  type ClaimVerificationRecord,
  isClaimVerificationOpen,
} from './claim-verification';

/**
 * Record payment on an unpaid open request. An existing
 * payment or decided claim stays unchanged, keeping webhook retries idempotent.
 * Reach remains held until Spotify confirms it.
 *
 * A payment for a subscription this claim has not settled counts again in two
 * cases: the previous payment was reversed, or we rejected the claim. The
 * second reopens it for a new decision, so the money is never kept without a
 * person looking at it. Events for the subscription a rejection refunded, or
 * calls that name no subscription, never reopen anything.
 */
export function markClaimVerificationPaid(
  record: ClaimVerificationRecord | null,
  paidAt: Date,
  acquisitionId?: string | null,
  subscriptionId?: string
): ClaimVerificationRecord | null {
  if (!record) return null;
  const { paymentReversedAt, ...rest } = record;
  const payment = {
    status: 'pending_verification',
    paidAt: paidAt.toISOString(),
    acquisitionId: acquisitionId ?? record.acquisitionId ?? null,
    ...(subscriptionId ? { paidSubscriptionId: subscriptionId } : {}),
  } as const;
  const newSubscription =
    subscriptionId !== undefined &&
    subscriptionId !== record.paidSubscriptionId;
  if (record.status === 'rejected' && newSubscription) {
    return {
      ...rest,
      ...payment,
      paidAfterRejection: true,
      reopenCount: (record.reopenCount ?? 0) + 1,
      decidedAt: null,
      decidedBy: null,
      decisionReason: null,
      refundId: null,
    };
  }
  const paidAgain = paymentReversedAt !== undefined && newSubscription;
  if (
    !isClaimVerificationOpen(record) ||
    (record.paidAt !== null && !paidAgain)
  ) {
    return null;
  }
  return { ...rest, ...payment };
}

/** Record that the payment on an undecided claim was refunded or disputed. */
export function markClaimPaymentReversed(
  record: ClaimVerificationRecord | null,
  subscriptionId: string,
  reversedAt: Date
): ClaimVerificationRecord | null {
  if (
    record?.status !== 'pending_verification' ||
    record.paidAt === null ||
    record.paymentReversedAt !== undefined ||
    (record.paidSubscriptionId !== undefined &&
      record.paidSubscriptionId !== subscriptionId)
  ) {
    return null;
  }
  return { ...record, paymentReversedAt: reversedAt.toISOString() };
}
