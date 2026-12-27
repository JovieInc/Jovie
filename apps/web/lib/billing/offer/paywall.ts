import type { ProductCapabilityId } from '@/data/product-truth/registry';
import { computeRatePercent } from '@/lib/analytics/metrics';
import { getEntitlements } from '@/lib/entitlements/registry';
import { cadencePhrase } from './claims';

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

export const UPGRADE_OFFER_LINES = [
  {
    id: 'emails',
    capability: 'fan-crm',
    entitlement: 'canExportContacts',
    proof: 'app/api/dashboard/audience/subscribers/route.test.ts',
    title: "Your fans' emails, to keep",
    detail: "Fans who shared and didn't opt out",
  },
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
  emails: {
    title: '{n} fans shared their email.',
    subtitle: 'Download all {n} with Pro.',
  },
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
  emailCount: number | null;
  releaseInWindow: boolean;
  canRequestBadge: boolean;
};
export function paywallFor({
  emailCount,
  releaseInWindow,
  canRequestBadge,
}: PaywallFacts) {
  const version =
    emailCount !== null && emailCount >= 10
      ? 'emails'
      : releaseInWindow || !canRequestBadge
        ? 'taps'
        : 'badge';
  const headline = headlines[version];
  const render = (text: string) =>
    text
      .replaceAll('{n}', emailCount?.toLocaleString('en-US') ?? '')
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

export const paywall = {
  name: pro.marketing.displayName,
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
    `${price} ${interval === 'year' ? 'yearly' : 'monthly'}${salesTaxMode === 'added' ? ' plus any tax,' : ''} until you cancel. No partial refunds.`,
  privateTerms:
    "Your page goes public once a person confirms it's you. Paying doesn't skip that. If we can't, we cancel and refund your first month.",
  explanation: 'How it works',
  free: 'If you leave Pro, your page stays free and fans can still sign up on it.',
  previewLabel: (name: string, username: string) =>
    `${name}'s page at jov.ie/${username}`,
  alerts: 'Get Alerts',
  releaseDate: (when: string) => `Out ${when}`,
} as const;

export const paidScreen = {
  title: "You're on Jovie Pro.",
  private: "Confirm it's you, and your page goes public.",
  withEmails: 'Download your list, or get your badge next.',
  noEmails: 'Get your badge next.',
  open: 'Open Jovie',
  steps: [
    'Copy this line.',
    'Paste it in one of these bios: Spotify, Instagram, X, TikTok, Facebook.',
    'Tell us which one.',
  ],
  otherBios: 'Others need a link from your Spotify page.',
  checking:
    "A person checks within 24 hours. Keep the line up until Jovie shows you're confirmed.",
} as const;
export const sidebarCard = {
  checking: "We're checking it's you.",
  pageConfirmed: 'Confirmed. Your page is public.',
  badgeConfirmed: 'Confirmed. Your badge is on.',
  pageFailed: "We couldn't confirm it's you.",
  refunded: 'First month refunded.',
  bioFailed: "We couldn't confirm it's you. Check your bio line.",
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

export function hasFirstWeekOrUpcoming(
  releases: readonly { releaseDate?: string | null }[],
  now: number
) {
  return releases.some(
    ({ releaseDate }) =>
      releaseDate &&
      Math.floor(Date.parse(releaseDate) / day) >= Math.floor(now / day) - 7
  );
}
export const FREE_AFTER_PRO = paywall.free;
export const CHECKOUT_PROOF_TERMS = paywall.privateTerms;
export const UPGRADE_ACTIVE_SUMMARY = 'Your first-week release reports are on.';
