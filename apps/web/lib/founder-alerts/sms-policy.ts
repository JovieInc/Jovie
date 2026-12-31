import type { Kind } from './contract';

/** Founder SMS is only for payments. Other alert kinds use push or email. */
const PAYMENT_SMS_KINDS = new Set<Kind>([
  'paid',
  'cancelled',
  'payment_failed',
  'dispute',
  'refund_requested',
  'refunded',
]);

export function founderAlertMayText(kind: Kind) {
  return PAYMENT_SMS_KINDS.has(kind);
}
