import type { Facts, Kind } from './contract';

/** Payment-related founder alerts may SMS (Summer topic `alert-<kind>`). */
const PAYMENT_SMS_KINDS = new Set<Kind>([
  'paid',
  'cancelled',
  'payment_failed',
  'dispute',
  'refund_requested',
  'refunded',
]);

const URGENT_SMS_TOPICS = new Set<NonNullable<Facts['founderSmsUrgent']>>([
  'prod-down',
  'security',
  'spend',
]);

export type FounderAlertText = { headline: string; lines: string[] };

/**
 * Founder iMessage is payments, explicit urgent topics on facts, morning-style kinds
 * that set founderSmsUrgent, or push/email only. Copy is never pattern-matched.
 */
export function founderAlertMayText(
  kind: Kind,
  text?: FounderAlertText,
  facts?: Facts
) {
  if (PAYMENT_SMS_KINDS.has(kind)) return true;
  const topic = facts?.founderSmsUrgent;
  if (topic && URGENT_SMS_TOPICS.has(topic)) return true;
  void text;
  return false;
}

export const FOUNDER_ALERT_SMS_BY_KIND: Record<
  Kind,
  'sms-payments' | 'sms-facts-urgent' | 'push-email-only'
> = {
  signup: 'push-email-only',
  paid: 'sms-payments',
  cancelled: 'sms-payments',
  refund_requested: 'sms-payments',
  refunded: 'sms-payments',
  payment_failed: 'sms-payments',
  dispute: 'sms-payments',
  stuck: 'push-email-only',
  overnight: 'push-email-only',
  test: 'push-email-only',
};
