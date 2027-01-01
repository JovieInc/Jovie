import { createHash } from 'node:crypto';

import { founderBillingCopy } from '../billing/offer/founder-alerts';

export const schema = 'jovie.founder-alert/v1';
export type Kind =
  | 'signup'
  | 'paid'
  | 'cancelled'
  | 'refund_requested'
  | 'refunded'
  | 'payment_failed'
  | 'dispute'
  | 'stuck'
  | 'overnight'
  | 'test';
export type Step = 'claim' | 'checkout' | 'start';
/** Explicit SMS allowlist topics. Copy is never pattern-matched. */
export type FounderSmsUrgentTopic =
  | 'prod-down'
  | 'security'
  | 'spend'
  | 'morning-brief'
  | 'metric-drop';
export interface Facts {
  amount?: string;
  plan?: string;
  retry?: number;
  failed?: boolean;
  cancellation?: { subscription: string; deleted: boolean };
  step?: Step;
  /** When set, founder SMS is allowed for this alert regardless of kind. */
  founderSmsUrgent?: FounderSmsUrgentTopic;
  /** Overnight groups text when a member kind is a payment. */
  overnightMemberKinds?: Kind[];
}
export type Account =
  | { id: string }
  | { customer: string }
  | { charge: string };
export interface Entry {
  id: string;
  kind: Kind;
  account?: Account;
  facts?: Facts;
  occurredAt: string;
  state: 'queued' | 'sent' | 'suppressed' | 'failed' | 'grouped';
  attempts: number;
  texts?: number;
  next: number;
  lastError?: string;
  night?: string;
  members?: Entry[];
}
export function alertId(kind: Kind, key: string) {
  return createHash('sha256')
    .update(kind + ':' + key)
    .digest('hex');
}
const zone = 'America/Los_Angeles';
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  hour: '2-digit',
  hourCycle: 'h23',
});
export function quiet(date: Date) {
  const hour = Number(clock.format(date));
  return hour >= 22 || hour < 8;
}
export function heldNight(kind: Kind, date: Date) {
  if (
    !quiet(date) ||
    ![
      'signup',
      'paid',
      'cancelled',
      'refunded',
      'stuck',
      'overnight',
      'test',
    ].includes(kind)
  )
    return;
  // Use the local calendar date of the morning, including across DST.
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(
    date.getTime() + 2 * 3600000
  );
}
function clean(value?: string | null) {
  if (
    !value ||
    /@|https?:|\b(?:cus|sub|evt|ch|in|pi)_|[a-f\d]{8}-[a-f\d]{4}/i.test(value)
  )
    return '';
  return value
    .replaceAll(/[\p{Extended_Pictographic}\p{C}—]/gu, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, 70);
}
export function copy(
  entry: Entry,
  person?: {
    artist?: string | null;
    name?: string | null;
    followers?: number | null;
    missing?: boolean;
  },
  items: string[] = []
) {
  const name =
    clean(person?.artist) ||
    clean(person?.name) ||
    (person?.missing ? 'Unknown account' : 'Someone new');
  const { amount, plan, retry, step, failed } = entry.facts ?? {};
  const sum = amount ? ', ' + amount : '';
  const headlines: Record<Kind, string> = {
    signup: 'New sign-up: ' + name,
    paid:
      name +
      ' just paid' +
      (amount ? ' ' + amount : '') +
      (plan ? ' for ' + clean(plan) : ''),
    cancelled: 'Cancelled: ' + name,
    payment_failed: 'Payment failed: ' + name + sum,
    refunded:
      (failed ? founderBillingCopy.failed : founderBillingCopy.refunded) +
      name +
      sum,
    refund_requested: founderBillingCopy.requested + name,
    dispute: 'Payment disputed: ' + name + sum,
    stuck:
      (step === 'claim'
        ? 'Stuck setting up a profile: '
        : 'Stuck at checkout: ') + name,
    overnight: 'Overnight updates',
    test: 'Alerts are on',
  };
  const lines: string[] = [];
  if (entry.kind === 'test') lines.push(founderBillingCopy.enabled);
  if (entry.kind === 'signup' && person?.followers != null)
    lines.push(
      'Artist on Spotify, ' +
        person.followers.toLocaleString('en-US') +
        ' followers'
    );
  if (person?.missing)
    lines.push(
      "Their account was deleted or isn't linked, so there's no name to show."
    );
  if (retry)
    lines.push(
      'Stripe tries again on ' +
        new Date(retry * 1000).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: zone,
        }) +
        '.'
    );
  if (step === 'claim') lines.push("Hasn't claimed a profile yet.");
  if (step === 'checkout')
    lines.push("Opened checkout at least 45 minutes ago and hasn't paid.");
  if (step === 'start') lines.push("We couldn't open checkout.");
  if (entry.kind === 'overnight') {
    lines.push(...items.slice(0, 5));
    if (items.length > 5) lines.push('And ' + (items.length - 5) + ' more.');
  }
  return {
    schema,
    id: entry.id,
    kind: entry.kind,
    occurredAt: entry.occurredAt,
    headline: headlines[entry.kind].slice(0, 120),
    lines,
  };
}
