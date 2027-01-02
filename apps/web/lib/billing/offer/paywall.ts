import type { ProductCapabilityId } from '@/data/product-truth/registry';
import { computeRatePercent } from '@/lib/analytics/metrics';
import { getEntitlements } from '@/lib/entitlements/registry';
import { cadencePhrase, claims } from './claims';

const pro = getEntitlements('pro');
const free = getEntitlements('free');
type Line = {
  id: string;
  capability: ProductCapabilityId;
  entitlement: keyof typeof pro.booleans | 'aiWeeklyMessageLimit';
  proof: `${string}.test.ts` | `${string}.test.tsx`;
  title: string;
  detail: string;
};

// Only what Free does not have. Every plan can download its list, so the list
// is never sold here.
export const UPGRADE_OFFER_LINES = [
  {
    id: 'taps',
    capability: 'analytics',
    entitlement: 'canAccessAdvancedAnalytics',
    proof: 'components/organisms/release-sidebar/ReleaseResultsPanel.test.tsx',
    title: 'Which music app people tap',
    detail: 'First week of each release',
  },
  {
    id: 'badge',
    capability: 'verified-badge',
    entitlement: 'canBeVerified',
    proof: 'tests/unit/api/verification/request.test.ts',
    title: 'A verified badge',
    detail: "Once we've checked it's you",
  },
  {
    id: 'messages',
    capability: 'ai-assistant',
    entitlement: 'aiWeeklyMessageLimit',
    proof: 'lib/billing/offer/paywall.test.ts',
    title: '{pro} AI chat messages a week',
    detail: 'Free gets {free}',
  },
] as const satisfies readonly Line[];

export const RELEASE_REPORT_DESCRIPTION =
  'Taps on your release page, in the first week of each release.';
export const headlines = {
  taps: {
    title: 'See which music app people tap.',
    subtitle: RELEASE_REPORT_DESCRIPTION,
  },
  badge: {
    title: 'Get a verified badge.',
    subtitle: "A person checks it's you, then it shows on your page.",
  },
} as const;

export type PaywallFacts = {
  canRequestBadge: boolean;
};
// The badge leads whenever it can be had. Taps lead only for an artist who
// already has it.
export function paywallFor({ canRequestBadge }: PaywallFacts) {
  const version = canRequestBadge ? 'badge' : 'taps';
  const headline = headlines[version];
  const render = (text: string) =>
    text
      .replaceAll('{pro}', String(pro.limits.aiWeeklyMessageLimit))
      .replaceAll('{free}', String(free.limits.aiWeeklyMessageLimit));
  const lines = UPGRADE_OFFER_LINES.filter(
    line => line.entitlement !== 'canBeVerified' || canRequestBadge
  )
    .sort((a, b) => Number(b.id === version) - Number(a.id === version))
    .map(line => ({
      id: line.id,
      title: render(line.title),
      detail: render(line.detail),
    }));
  return {
    version,
    title: render(headline.title),
    subtitle: render(headline.subtitle),
    lines,
  };
}

/** The seller's name as it reads on Stripe's own page and receipt. */
export const SOLD_THROUGH = 'Link, by Stripe';

export const paywall = {
  name: pro.marketing.displayName,
  onPlan: `You're on ${pro.marketing.displayName}.`,
  button: 'Get Jovie Pro',
  exit: 'Not now',
  opening: 'Opening Checkout…',
  slow: 'Stripe is taking a while to open.',
  stripeLink: 'Continue to Stripe',
  unavailable: 'We couldn’t load your price.',
  retry: 'Try again',
  continue: 'Continue',
  cadence: cadencePhrase,
  interval: 'Billing interval',
  monthly: 'Monthly',
  yearly: (percent: number) => `Yearly, save ${percent}%`,
  terms: (
    price: string,
    interval: 'year' | 'month',
    salesTaxMode: 'off' | 'added' | 'included' = 'off'
  ) =>
    `${price} ${cadencePhrase(interval)}${salesTaxMode === 'added' ? ' plus any tax,' : ''} until you cancel. Cancel anytime in Settings > Billing. ${claims(['billing.refund'])}`,
  soldThrough: `Sold through ${SOLD_THROUGH}. Your card statement says link.com.`,
  privateTerms:
    "Your page goes public once a person confirms it's you. Paying doesn't skip that. If we can't, we cancel and refund your first month.",
  explanation: 'How it works',
  free: 'If you leave Pro, your page stays free and fans can still sign up on it.',
  previewLabel: (name: string, username: string) =>
    `${name}'s page at jov.ie/${username}`,
  alerts: 'Get Alerts',
  releaseDate: (when: string) => `Out ${when}`,
} as const;

export function getAnnualSavingsPercent(
  monthlyAmount: number,
  annualAmount: number
): number {
  const yearlyAtMonthly = monthlyAmount * 12;
  return computeRatePercent(yearlyAtMonthly - annualAmount, yearlyAtMonthly, 0);
}

const day = 86_400_000;
export function releaseWhen(releaseDate: string, now: number) {
  // The release page renders the calendar date in UTC, regardless of viewer locale.
  const days =
    Math.floor(Date.parse(releaseDate) / day) - Math.floor(now / day);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

export const FREE_AFTER_PRO = paywall.free;
export const CHECKOUT_PROOF_TERMS = paywall.privateTerms;
