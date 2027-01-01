import type { Facts, FounderSmsUrgentTopic, Kind } from './contract';

/** Payment founder alerts still text Tim (Summer topic `alert-<kind>`). */
export const PAYMENT_SMS_KINDS = [
  'paid',
  'cancelled',
  'payment_failed',
  'dispute',
  'refund_requested',
  'refunded',
] as const satisfies readonly Kind[];

const PAYMENT_SMS_KIND_SET = new Set<Kind>(PAYMENT_SMS_KINDS);

/**
 * Explicit urgent topics that may SMS. Copy is never pattern-matched.
 * `security` covers leaked secrets and critical security.
 * `spend` covers Vercel 75% and 100% budget alerts.
 * `metric-drop` covers projection slips or sudden drops the factory is not already fixing.
 */
export const URGENT_SMS_TOPICS = [
  'prod-down',
  'security',
  'spend',
  'morning-brief',
  'metric-drop',
] as const satisfies readonly FounderSmsUrgentTopic[];

const URGENT_SMS_TOPIC_SET = new Set<string>(URGENT_SMS_TOPICS);

/** Vercel budget percents that still text Tim. 50/90 stay dashboard/Ovie. */
export const FOUNDER_SMS_SPEND_PERCENTS = [75, 100] as const;

export type FounderAlertText = { headline: string; lines: string[] };
export type FounderTextRoute = 'sms' | 'ovie-dashboard';

export function customerVoiceFounderText(urgent: boolean): FounderTextRoute {
  return urgent ? 'sms' : 'ovie-dashboard';
}

/**
 * Founder iMessage is payments, overnight groups that hold a payment or
 * urgent topic, explicit urgent facts, or push/email only. Copy is never
 * pattern-matched.
 */
export function founderAlertMayText(
  kind: Kind,
  text?: FounderAlertText,
  facts?: Facts
): boolean {
  void text;
  if (PAYMENT_SMS_KIND_SET.has(kind)) return true;
  const topic = facts?.founderSmsUrgent;
  if (topic && URGENT_SMS_TOPIC_SET.has(topic)) return true;
  if (
    kind === 'overnight' &&
    facts?.overnightMemberKinds?.some(memberKind =>
      PAYMENT_SMS_KIND_SET.has(memberKind)
    )
  )
    return true;
  return false;
}

export const FOUNDER_ALERT_SMS_BY_KIND: Record<
  Kind,
  'sms-payments' | 'sms-overnight-if-urgent' | 'push-email-only'
> = {
  signup: 'push-email-only',
  paid: 'sms-payments',
  cancelled: 'sms-payments',
  refund_requested: 'sms-payments',
  refunded: 'sms-payments',
  payment_failed: 'sms-payments',
  dispute: 'sms-payments',
  stuck: 'push-email-only',
  overnight: 'sms-overnight-if-urgent',
  test: 'push-email-only',
};
