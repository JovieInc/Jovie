import type { Kind } from './contract';

/** Payment-related founder alerts may SMS (Summer topic `alert-<kind>`). */
const PAYMENT_SMS_KINDS = new Set<Kind>([
  'paid',
  'cancelled',
  'payment_failed',
  'dispute',
  'refund_requested',
  'refunded',
]);

/** Non-payment kinds may still SMS when copy matches Summer urgent SMS reasons. */
const URGENT_SMS_PATTERNS = {
  'prod-down':
    /\b(prod(uction)?\s+down|site is down|jov\.ie is down|production (is )?down)\b/i,
  security: /\b(security|breach|credential|incident)\b/i,
  spend: /\b(spend|budget|vercel pause|cost anomaly)\b/i,
} as const;

export type FounderAlertText = { headline: string; lines: string[] };

function urgentSmsFromCopy(text: FounderAlertText) {
  const haystack = [text.headline, ...text.lines].join('\n');
  return Object.values(URGENT_SMS_PATTERNS).some(pattern =>
    pattern.test(haystack)
  );
}

/** Founder iMessage is only payments or urgent prod/security/spend copy; else push then email. */
export function founderAlertMayText(kind: Kind, text?: FounderAlertText) {
  if (PAYMENT_SMS_KINDS.has(kind)) return true;
  if (text && urgentSmsFromCopy(text)) return true;
  return false;
}

export const FOUNDER_ALERT_SMS_BY_KIND: Record<
  Kind,
  'sms-payments' | 'sms-urgent-copy' | 'push-email-only'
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
