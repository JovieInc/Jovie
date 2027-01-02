/**
 * Registered offer claims. Every user-visible sentence about price, trial,
 * billing, renewal, cancellation or limits is one of these, rendered from
 * `OFFER`. A claim that does not apply under the current offer (for example a
 * trial claim while `trial.enabled` is false) renders to `null`, so flipping
 * the offer removes the sentence everywhere at once.
 */

import { isSwitchedOff } from '@/lib/entitlements/delivery';
import { checkBoolean } from '@/lib/entitlements/registry';
import { formatAmount, formatAmountNoCents } from '@/lib/utils/format-number';
import { OFFER, type Offer } from './offer';

export type ClaimId =
  | 'price.free'
  | 'price.free_short'
  | 'price.pro'
  | 'pro.release_results'
  | 'currency'
  | 'trial.pricing_card'
  | 'trial.pricing_close'
  | 'trial.summary'
  | 'trial.home_note'
  | 'trial.home_support'
  | 'trial.no_card'
  | 'trial.ends_to_free'
  | 'trial.never_charged_automatically'
  | 'trial.includes_fan_emails'
  | 'billing.charged_at_checkout'
  | 'billing.upgrade_during_trial'
  | 'billing.checkout_unfinished'
  | 'billing.cancel_email'
  | 'billing.renewal'
  | 'billing.cancel'
  | 'billing.pricing_cadence'
  | 'billing.pricing_cancel'
  | 'billing.cancel_short'
  | 'billing.cancel_and_refund'
  | 'billing.refund'
  | 'billing.refund_approval'
  | 'billing.checkout_terms'
  | 'billing.checkout_terms_yearly';

interface ClaimDef {
  readonly id: ClaimId;
  /** Surface families allowed to render this claim. Documentation plus test input. */
  readonly appliesTo: (offer: Offer) => boolean;
  readonly render: (offer: Offer) => string;
}

const money = (cents: number): string =>
  cents % 100 === 0 ? formatAmountNoCents(cents) : formatAmount(cents);

const trialOn = (o: Offer): boolean => o.trial.enabled;

const checkoutTermsApply = (o: Offer): boolean =>
  o.terms.cancel === 'anytime_effective_end_of_period' &&
  o.terms.refund === 'one_full_refund';

const CANCEL_IN_SETTINGS = 'Cancel anytime in Settings > Billing.';

const refundLine = (o: Offer): string =>
  `One full refund per person, if you ask within ${o.terms.refundWindowDays} days after your most recent charge.`;

const DEFS: readonly ClaimDef[] = [
  {
    id: 'price.free',
    appliesTo: () => true,
    render: () =>
      'Your Jovie profile stays free forever and keeps audience capture.',
  },
  {
    id: 'price.free_short',
    appliesTo: () => true,
    render: () => 'Jovie profiles are free forever.',
  },
  {
    id: 'price.pro',
    appliesTo: () => true,
    render: o =>
      `${o.plans.pro.displayName} is ${money(o.plans.pro.amountCents)}/${o.plans.pro.interval === 'month' ? 'month' : 'year'}.`,
  },
  {
    id: 'pro.release_results',
    appliesTo: () =>
      checkBoolean('pro', 'canAccessAdvancedAnalytics') &&
      !isSwitchedOff('canAccessAdvancedAnalytics'),
    render: () => 'Every release’s first week, counted by music app.',
  },
  {
    id: 'currency',
    appliesTo: () => true,
    render: o => `Prices are in ${o.currency.toUpperCase()}.`,
  },
  {
    id: 'trial.pricing_card',
    appliesTo: o =>
      trialOn(o) && !o.trial.requiresCard && !o.trial.chargedAutomatically,
    render: () => 'No card to start. It never charges by itself.',
  },
  {
    id: 'trial.pricing_close',
    appliesTo: o => trialOn(o) && !o.trial.requiresCard,
    render: o =>
      o.trial.days === 14
        ? 'Free for two weeks. No card.'
        : `Free for ${o.trial.days} days. No card.`,
  },
  {
    id: 'trial.summary',
    appliesTo: trialOn,
    render: o =>
      `New profiles start with a ${o.trial.days}-day ${o.plans.pro.displayName} trial.`,
  },
  {
    id: 'trial.home_note',
    appliesTo: o =>
      trialOn(o) && !o.trial.requiresCard && o.plans.free.amountCents === 0,
    render: () => 'Free. No card.',
  },
  {
    id: 'trial.home_support',
    appliesTo: o =>
      trialOn(o) &&
      !o.trial.requiresCard &&
      o.trial.endsInto === 'free' &&
      !o.trial.chargedAutomatically,
    render: o =>
      `Your first ${o.trial.days === 14 ? 'two weeks' : o.trial.days + ' days'} include ${o.plans.pro.displayName.replace(/^Jovie /, '')}, with no card. Keep it, or go back to free.`,
  },
  {
    id: 'trial.no_card',
    appliesTo: o => trialOn(o) && !o.trial.requiresCard,
    render: () => 'No credit card needed for the trial.',
  },
  {
    id: 'trial.ends_to_free',
    appliesTo: o => trialOn(o) && o.trial.endsInto === 'free',
    render: () => 'The trial returns to Free unless you upgrade.',
  },
  {
    id: 'trial.never_charged_automatically',
    appliesTo: o => trialOn(o) && !o.trial.chargedAutomatically,
    render: () => 'You are only charged if you choose to upgrade.',
  },
  {
    id: 'trial.includes_fan_emails',
    appliesTo: o => trialOn(o) && !isSwitchedOff('canSendNotifications'),
    render: o =>
      `The trial includes up to ${o.trial.fanEmailAllowance} fan emails.`,
  },
  {
    id: 'billing.charged_at_checkout',
    appliesTo: o => o.checkout.chargedAt === 'checkout',
    render: o => `${o.plans.pro.displayName} is charged when you check out.`,
  },
  {
    id: 'billing.upgrade_during_trial',
    appliesTo: trialOn,
    render: o =>
      o.checkout.upgradeDuringTrial === 'carry_remaining_days'
        ? 'If you upgrade during your trial, billing starts when the trial would have ended.'
        : 'If you upgrade during your trial, billing starts today.',
  },
  {
    id: 'billing.checkout_unfinished',
    appliesTo: () => true,
    render: () => "You haven't been charged.",
  },
  {
    id: 'billing.cancel_email',
    appliesTo: o => o.terms.cancel === 'anytime_effective_end_of_period',
    render: () => 'Cancel any time.',
  },
  {
    id: 'billing.renewal',
    appliesTo: o => o.terms.renewal === 'monthly_until_cancelled',
    render: () => 'Renews monthly until you cancel.',
  },
  {
    id: 'billing.cancel',
    appliesTo: o => o.terms.cancel === 'anytime_effective_end_of_period',
    render: () => 'Cancel anytime and keep Pro to the end of the paid month.',
  },
  {
    id: 'billing.pricing_cadence',
    appliesTo: o => o.plans.pro.interval === 'month',
    render: () => 'a month',
  },
  {
    id: 'billing.pricing_cancel',
    appliesTo: o =>
      o.terms.cancel === 'anytime_effective_end_of_period' &&
      o.plans.pro.interval === 'month',
    render: o =>
      `Cancel anytime. You keep ${o.plans.pro.displayName.replace(/^Jovie /, '')} to the end of the month.`,
  },
  {
    id: 'billing.cancel_short',
    appliesTo: o => o.terms.cancel === 'anytime_effective_end_of_period',
    render: () => 'Cancel anytime.',
  },
  {
    id: 'billing.cancel_and_refund',
    appliesTo: checkoutTermsApply,
    render: o =>
      [
        'Cancel anytime in Settings > Billing and keep Pro to the end of the period you paid for.',
        `Once per person, if you ask within ${o.terms.refundWindowDays} days after your most recent charge, we refund it in full.`,
        `Email ${o.terms.supportEmail} to ask.`,
        "Pro ends the day we refund you, and you won't be charged again unless you subscribe again.",
        'Your page, smart links and saved contacts stay on Free, which shows a shorter history of your stats.',
        `If a problem on our side charged you by mistake or stopped Pro from working, tell us within ${o.terms.refundWindowDays} days.`,
        "We'll refund that charge even if you've had a refund before, or credit it to your next bill if you'd rather keep Pro.",
        "We don't give any other refunds, including for part of a paid period.",
      ].join(' '),
  },
  {
    id: 'billing.refund',
    appliesTo: o => o.terms.refund === 'one_full_refund',
    render: refundLine,
  },
  {
    id: 'billing.refund_approval',
    appliesTo: o => o.terms.refund === 'one_full_refund',
    render: () => 'Charges and canceling. A person approves refunds',
  },
  {
    id: 'billing.checkout_terms',
    appliesTo: o =>
      checkoutTermsApply(o) && o.terms.renewal === 'monthly_until_cancelled',
    render: o =>
      `Renews monthly until you cancel. ${CANCEL_IN_SETTINGS} ${refundLine(o)}`,
  },
  {
    id: 'billing.checkout_terms_yearly',
    appliesTo: checkoutTermsApply,
    render: o =>
      `Renews yearly until you cancel. ${CANCEL_IN_SETTINGS} ${refundLine(o)}`,
  },
];

const BY_ID = new Map<ClaimId, ClaimDef>(DEFS.map(d => [d.id, d]));

export const CLAIM_IDS: readonly ClaimId[] = DEFS.map(d => d.id);

/** Text of a registered claim, or null when it does not apply to the current offer. */
export function claim(id: ClaimId, offer: Offer = OFFER): string | null {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unregistered offer claim: ${id}`);
  return def.appliesTo(offer) ? def.render(offer) : null;
}

/** Like `claim` but throws when the claim does not apply. For surfaces that cannot omit it. */
export function requireClaim(id: ClaimId, offer: Offer = OFFER): string {
  const text = claim(id, offer);
  if (text === null) {
    throw new Error(
      `Offer claim ${id} does not apply to offer ${offer.version}`
    );
  }
  return text;
}

/** Join claims that apply, in order. Missing (not applicable) claims are skipped. */
export function claims(ids: readonly ClaimId[], offer: Offer = OFFER): string {
  return ids
    .map(id => claim(id, offer))
    .filter((t): t is string => t !== null)
    .join(' ');
}

/**
 * Account-state line for a profile that is currently trialing. Unlike the
 * registered claims it describes the viewer's own trial, so it renders even
 * when the offer stops granting new trials.
 */
export function trialStatusLine(endsLabel: string | null): string {
  return endsLabel
    ? `Your trial ends ${endsLabel}. Get Pro to keep it after that.`
    : 'Your trial is active. Get Pro to keep it after it ends.';
}

export function trialEndedLine(endedLabel: string): string {
  return `Your trial ended ${endedLabel}`;
}

export type CloserPath = 'checkout_now' | 'free_profile';

/**
 * The chat closer. The text is tied to where the CTA leads: a checkout CTA
 * says what checkout does (charges now) and can never say "no card", because
 * the "no card" claim describes the trial path, not the checkout path.
 */
export function closerLine(
  path: CloserPath,
  ctx: { readonly trialing?: boolean } = {},
  offer: Offer = OFFER
): string {
  if (path === 'free_profile') {
    return claims(['price.free'], offer);
  }
  return claims(
    [
      'price.pro',
      'billing.charged_at_checkout',
      ...(ctx.trialing ? (['billing.upgrade_during_trial'] as const) : []),
      'billing.renewal',
      'billing.cancel',
      'billing.refund',
      'price.free',
    ],
    offer
  );
}

/** All applicable claims as `{id, text}`; the surface of truth for the live check and the LLM guard. */
export function allClaims(
  offer: Offer = OFFER
): readonly { readonly id: ClaimId; readonly text: string }[] {
  return DEFS.flatMap(d =>
    d.appliesTo(offer) ? [{ id: d.id, text: d.render(offer) }] : []
  );
}

/**
 * Prose shapes that are false under the current offer. Used by the lint and
 * the LLM output guard in addition to registered-claims-only.
 */
export const FORBIDDEN_CLAIM_SHAPES: readonly {
  readonly id: string;
  readonly pattern: RegExp;
  readonly when: (offer: Offer) => boolean;
  readonly why: string;
}[] = [
  {
    id: 'trial.auto_convert',
    pattern:
      /(?:then|after(?:\s+(?:your|the))?(?:\s+\d+-day)?\s+trial,?)\s+(?:you(?:'ll|’ll|\s+will)\s+be\s+|we(?:'ll|’ll|\s+will)\s+|it\s+(?:will\s+)?|automatically\s+)?(?:charged|billed|convert|auto-?renew)/i,
    when: o => o.trial.mechanism === 'entitlement',
    why: 'The entitlement trial never converts to a charge by itself.',
  },
  {
    id: 'trial.price_after_trial',
    pattern:
      /\$\d[\d.,]*\s*(?:\/\s?mo(?:nth)?|a\s+month|per\s+month)?\s+after\s+(?:a|the|your)\s+(?:\d+-day\s+)?trial/i,
    when: o => o.trial.mechanism === 'entitlement',
    why: 'A price "after the trial" implies automatic conversion; the entitlement trial has none.',
  },
  {
    id: 'trial.no_card_checkout',
    pattern:
      /no\s+(?:credit\s+)?card[^.]*\bcheckout\b|\bcheckout\b[^.]*no\s+(?:credit\s+)?card/i,
    when: o => o.checkout.paymentMethodCollection === 'always',
    why: 'Checkout always collects a card.',
  },
  {
    id: 'refund_or_guarantee',
    pattern: /money[- ]back|\bguarantee/i,
    when: o => o.terms.guarantee === null,
    why: 'No money-back guarantee is offered.',
  },
  {
    id: 'refund_unpublished',
    pattern: /\brefunds?\b/i,
    when: o => o.terms.refund === null,
    why: 'No refund policy is published.',
  },
  {
    id: 'refund_promise',
    pattern:
      /(?<!\bno\s)(?:full|prorated|pro-rated|partial)\s+refund|\brefund(?:s|ed)?\s+(?:within|if|after|for|on)\b|\bwe(?:'ll| will)\s+refund|\brefundable/i,
    when: o => o.terms.refund === 'one_full_refund',
    why: 'The only refund promise is the registered one: once per person, in full, within the window. Any other window, amount or condition is false.',
  },
];

const REFUND_CLAIM_IDS = [
  'billing.cancel_and_refund',
  'billing.refund',
] as const satisfies readonly ClaimId[];

export function forbiddenShapeViolations(
  text: string,
  offer: Offer = OFFER
): readonly string[] {
  // The registered refund sentences are the one refund promise that is true.
  const unregistered = REFUND_CLAIM_IDS.reduce((rest, id) => {
    const registered = claim(id, offer);
    return registered ? rest.replaceAll(registered, '') : rest;
  }, text);
  return FORBIDDEN_CLAIM_SHAPES.filter(
    s =>
      s.when(offer) &&
      s.pattern.test(s.id === 'refund_promise' ? unregistered : text)
  ).map(s => s.id);
}

/** How often a price recurs, as it reads after the amount ("a month"). */
export function cadencePhrase(interval: 'month' | 'year'): string {
  return interval === 'year' ? 'a year' : 'a month';
}

/** What a plan's next date is, in front of the date ("Renews January 12"). */
export function planDateWord(ending: boolean): string {
  return ending ? 'Ends' : 'Renews';
}

export function claimCostAnswer(offer: Offer = OFFER): string {
  requireClaim('price.free', offer);
  const pro = offer.plans.pro;
  return `Nothing. ${pro.displayName} is ${money(pro.amountCents)} ${cadencePhrase(pro.interval)}, and you can say no to it.`;
}

/** The renewal and cancellation line that sits by a checkout button. */
export function checkoutTerms(
  interval: 'month' | 'year',
  offer: Offer = OFFER
): string | null {
  return claim(
    interval === 'year'
      ? 'billing.checkout_terms_yearly'
      : 'billing.checkout_terms',
    offer
  );
}

/** Confirmed checkout facts come from the session, including a buyer's price lock. */
export function formatReceipt(receipt: {
  total?: number;
  currency?: string;
  renewsAt?: number;
  paymentStatus: string | null;
}) {
  const { total, currency } = receipt;
  const renews = new Date((receipt.renewsAt ?? 0) * 1000);
  if (receipt.paymentStatus !== 'paid' || total === undefined || !currency)
    return null;
  if (renews.getTime() <= Date.now()) return null;
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  const amount = money.format(
    total / 10 ** (money.resolvedOptions().maximumFractionDigits ?? 2)
  );
  return `Paid ${amount}. Renews ${renews.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.`;
}

/** Receipts use the buyer's actual Stripe cadence and next invoice total. */
export function receiptBillingTerms(
  renewing: boolean,
  every?: string,
  amount?: string
) {
  if (!renewing || !claim('billing.cancel_short'))
    return 'Manage your plan in ';
  const renewal =
    every && amount && claim('billing.renewal')
      ? `Renews every ${every} at ${amount} until you cancel. `
      : '';
  return renewal + 'Cancel any time in ';
}

/** The refund promise a renewal receipt restates, in the checkout's words. */
export const receiptRefundTerms = (renewing: boolean): string | null =>
  renewing ? claim('billing.refund') : null;
