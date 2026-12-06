/**
 * Published offer truth for pricing + auth handoff (JOV-6202 / JOV-5814).
 *
 * Derives from billing/entitlement config and the published Artist Visibility offer.
 * Retain the legacy trial and Max helpers for auth compatibility, but keep them out
 * of the new-acquisition public claim collection.
 * Public marketing/pricing surfaces must read claims from this module.
 */

import { APP_ROUTES } from '@/constants/routes';
import { claim, claims, requireClaim } from '@/lib/billing/offer/claims';
import {
  ARTIST_VISIBILITY_OFFER,
  PLAN_PRICES,
  toCents,
} from '@/lib/config/plan-prices';
import { formatAmount, formatAmountNoCents } from '@/lib/utils/format-number';

export { ARTIST_VISIBILITY_OFFER } from '@/lib/config/plan-prices';

/** Public /pricing offer lock. Free, Pro, and Enterprise only; no Max price. */
export const ARTIST_VISIBILITY_OFFER_CONTRACT_ID =
  'artist-visibility-offer-contract-v1' as const;

/** Must not appear in the public /pricing document. */
export const FORBIDDEN_PUBLIC_PRICING_PAGE_MARKERS = [
  '$149',
  '149/mo',
  'Max Early Access',
  'marketing-pricing-plan-max',
] as const;

/** Implemented Pro reverse-trial length. Matches `activateTrial` + published terms. */
export const PRO_TRIAL_DURATION_DAYS = 14;

export type BillingInterval = 'month' | 'year';
export type PublicOfferPlan = 'free' | 'pro' | 'max' | 'enterprise';
export type MaxOfferStatus = 'purchase' | 'early_access' | 'contact_sales';

export const PRO_TRIAL_TRUTH = `${PRO_TRIAL_DURATION_DAYS}-day ${ARTIST_VISIBILITY_OFFER.pro.displayName} trial. No credit card. Returns to Free unless you upgrade.`;

/** EVENT: Tim, 2026-10-20 — Pro is self-serve; "Limited access" is retired. */
export const PRO_SELF_SERVE_TRUTH = `Self-serve. ${claims(['billing.cancel_short', 'billing.refund'])}`;

/**
 * EVENT: Tim, 2026-10-25 — the one public cancellation and refund sentence.
 * Rendered verbatim in the published terms; tests keep the two in step.
 */
export const CANCEL_AND_REFUND_TRUTH = requireClaim(
  'billing.cancel_and_refund'
);

export const FREE_PROFILE_TRUTH =
  'Your Jovie profile stays free forever and keeps audience capture.';

export const MAX_NO_TRIAL_TRUTH = 'Paid Max plan. No Max trial.';

export const MAX_EARLY_ACCESS_TRUTH =
  'For labels and multi-artist teams, contact sales. No self-service Max checkout.';

export function isMaxPurchaseEnabled(): boolean {
  return false;
}

export function getMaxOfferStatus(): MaxOfferStatus {
  return 'contact_sales';
}

export function validateBillingInterval(
  value: string | null | undefined
): BillingInterval | null {
  if (value === 'month' || value === 'year') return value;
  if (value === 'monthly') return 'month';
  if (value === 'annual' || value === 'yearly') return 'year';
  return null;
}

export function formatUsdAmount(amount: number): string {
  return Number.isInteger(amount)
    ? formatAmountNoCents(toCents(amount))
    : formatAmount(toCents(amount));
}

export function getAnnualMonthlyEquivalentUsd(yearlyUsd: number): number {
  return yearlyUsd / 12;
}

export function formatAnnualMonthlyEquivalent(yearlyUsd: number): string {
  return `${formatUsdAmount(getAnnualMonthlyEquivalentUsd(yearlyUsd))}/mo`;
}

/** New purchases only; aliases are normalized separately for legacy auth intent. */
export function isSelfServiceOffer(
  plan: string | null | undefined,
  interval: string | null | undefined = 'month'
): boolean {
  return (
    plan === 'free' ||
    (plan === 'pro' && validateBillingInterval(interval) === 'month')
  );
}

export function getPaidPlanPriceUsd(
  plan: 'pro' | 'max',
  interval: BillingInterval
): number {
  if (plan !== 'pro' || interval !== 'month') {
    throw new Error('Only monthly Pro is available for new subscriptions');
  }
  return PLAN_PRICES.pro.monthly;
}

export function getPlanSignupHref(
  plan: PublicOfferPlan,
  interval: BillingInterval = 'month'
): string {
  if (!isSelfServiceOffer(plan, interval)) {
    throw new Error('This offer is not available for self-service signup');
  }
  const params = new URLSearchParams({ plan });
  if (plan !== 'free') {
    params.set('interval', interval);
  }
  return `${APP_ROUTES.SIGNUP}?${params.toString()}`;
}

export function getPlanCtaLabel(plan: PublicOfferPlan): string {
  if (plan === 'free') return 'Claim your profile';
  if (plan === 'pro')
    return `Start ${PRO_TRIAL_DURATION_DAYS}-day ${ARTIST_VISIBILITY_OFFER.pro.displayName} trial`;
  return 'Contact sales';
}

export function getPlanOfferNote(plan: PublicOfferPlan): string {
  if (plan === 'free') return FREE_PROFILE_TRUTH;
  if (plan === 'pro') return PRO_TRIAL_TRUTH;
  return MAX_EARLY_ACCESS_TRUTH;
}

export function getMaxOfferBadge(): string {
  return 'Contact sales';
}

/** Public merchandising plans for new acquisition. Legacy Max remains lookup-only. */
export const PUBLIC_PRICING_CLAIM_PLANS = [
  'free',
  'pro',
  'enterprise',
] as const;
export type PublicPricingClaimPlan =
  (typeof PUBLIC_PRICING_CLAIM_PLANS)[number];

export const PUBLIC_CUSTOM_PRICE_LABEL = 'Custom';

export type PublicPriceClaim = {
  readonly plan: PublicOfferPlan;
  readonly displayName: string;
  readonly priceUsd: number | null;
  readonly annualPriceUsd: number | null;
  readonly priceLabel: string;
  readonly cadence: string | null;
  readonly badge: string;
  readonly note: string;
  readonly ctaLabel: string;
  readonly ctaHref: string;
  readonly selfService: boolean;
};

export function getContactSalesHref(): string {
  return ARTIST_VISIBILITY_OFFER.enterprise.href;
}

export function getPlanCtaHref(
  plan: PublicOfferPlan,
  interval: BillingInterval = 'month'
): string {
  if (isSelfServiceOffer(plan, interval)) {
    return getPlanSignupHref(plan, interval);
  }
  return getContactSalesHref();
}

export function formatPublicPriceDisplay(claim: PublicPriceClaim): string {
  if (!claim.cadence) return claim.priceLabel;
  return `${claim.priceLabel}${claim.cadence}`;
}

export function getPublicPriceClaim(plan: PublicOfferPlan): PublicPriceClaim {
  if (plan === 'free') {
    return {
      plan,
      displayName: ARTIST_VISIBILITY_OFFER.free.displayName,
      priceUsd: 0,
      annualPriceUsd: null,
      priceLabel: formatUsdAmount(0),
      cadence: null,
      badge: 'Free forever',
      note: FREE_PROFILE_TRUTH,
      ctaLabel: 'Claim my free profile',
      ctaHref: getPlanCtaHref(plan),
      selfService: true,
    };
  }

  if (plan === 'pro') {
    const priceUsd = getPaidPlanPriceUsd('pro', 'month');
    return {
      plan,
      displayName: ARTIST_VISIBILITY_OFFER.pro.displayName,
      priceUsd,
      annualPriceUsd: null,
      priceLabel: formatUsdAmount(priceUsd),
      cadence: '/mo',
      badge: 'Self-serve',
      note: PRO_SELF_SERVE_TRUTH,
      // Paid CTA names the plan and price (JOV-9692): never a bare "Claim".
      ctaLabel: `Start ${ARTIST_VISIBILITY_OFFER.pro.displayName}, ${formatUsdAmount(priceUsd)}/mo`,
      // `plan=pro` keeps the shared signup-intent contract on every
      // self-serve CTA; /claim/start persists the Pro monthly intent.
      ctaHref: `${APP_ROUTES.CLAIM}?plan=pro`,
      selfService: true,
    };
  }

  return {
    plan,
    displayName:
      plan === 'enterprise'
        ? ARTIST_VISIBILITY_OFFER.enterprise.displayName
        : 'Max',
    priceUsd: null,
    annualPriceUsd: null,
    priceLabel: PUBLIC_CUSTOM_PRICE_LABEL,
    cadence: null,
    badge: getMaxOfferBadge(),
    note:
      plan === 'enterprise' ? 'Scope by agreement.' : getPlanOfferNote(plan),
    ctaLabel: 'Contact sales',
    ctaHref: getPlanCtaHref(plan),
    selfService: false,
  };
}

/**
 * What the paid plan adds, in the homepage's short words. Each phrase stands
 * for a certified public pricing row (see `getPaidPlanAdditionNames`); tests
 * keep the two in step.
 */
export const HOMEPAGE_PAID_PLAN_SUMMARY = 'Countdown pages and release emails';

/**
 * The homepage's one offer line, under the hero actions and the claim close:
 * what stays free, what the paid plan adds, its price and the trial. Every
 * figure comes from the claims above (YC agent pressure test, 2026-12-06:
 * name the price, and say what the paid plan buys).
 */
export function getHomepageOfferLine(): string {
  const free = getPublicPriceClaim('free');
  const pro = getPublicPriceClaim('pro');
  const paid = `${free.badge}. ${HOMEPAGE_PAID_PLAN_SUMMARY}: ${formatPublicPriceDisplay(pro)}`;
  // Trial wording only while the offer grants a trial.
  if (claim('trial.summary') === null) return `${paid}.`;
  return `${paid}, first ${PRO_TRIAL_DURATION_DAYS} days free. ${claims(['trial.no_card'])}`.trim();
}

export function getPublicPriceClaims(): readonly PublicPriceClaim[] {
  return PUBLIC_PRICING_CLAIM_PLANS.map(plan => getPublicPriceClaim(plan));
}

export function hasPublicAnnualOffer(): boolean {
  return getPublicPriceClaims().some(claim => claim.annualPriceUsd !== null);
}
