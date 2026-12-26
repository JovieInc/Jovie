/**
 * What a reviewer reads on a paid artist claim before rejecting it. It states
 * what `refundFirstMonthAndCancel` does; it is not a published offer claim.
 */
export const CLAIM_REJECTION_REFUND_LINE =
  'Rejecting this claim cancels the subscription and refunds the first month.';

/** Customer status text. The claim screen selects it using Stripe's result. */
export const CLAIM_REJECTION_REFUND_STATUS_MESSAGE = {
  succeeded: ' We canceled your subscription and refunded your first month.',
  pending: ' Your refund is on its way.',
  failed: '',
};
