/**
 * Company-state billing / claim funnel event map.
 *
 * Home's `checkout_shown` / `checkout_started` / `claim_attempted` metrics
 * read these durable server_analytics_events names over a rolling 7d window.
 * Client gtag aliases (e.g. onboarding_checkout_initiated) are corroborating
 * only — never the authority for company-state.
 */

export const BILLING_FUNNEL_CONTRACT_VERSION = 'billing-funnel/v1' as const;

/** Rolling window company-state uses for these product funnel steps. */
export const BILLING_FUNNEL_WINDOW = 'rolling-7d' as const;

/**
 * Durable event names that back each company-state funnel field.
 * Multiple names are OR-counted (sum of matching rows) so aliases that
 * already land in the ledger can contribute without a second writer.
 */
export const COMPANY_FUNNEL_EVENT_NAMES = {
  checkout_shown: ['onboarding_checkout_shown'] as const,
  checkout_started: ['checkout_initiated'] as const,
  claim_attempted: ['claim_started'] as const,
} as const;

export type CompanyFunnelEventField = keyof typeof COMPANY_FUNNEL_EVENT_NAMES;

export const COMPANY_FUNNEL_EVENT_FIELDS = Object.keys(
  COMPANY_FUNNEL_EVENT_NAMES
) as CompanyFunnelEventField[];

export const ALL_COMPANY_FUNNEL_EVENT_NAMES = [
  ...new Set(Object.values(COMPANY_FUNNEL_EVENT_NAMES).flat()),
] as const;

export interface BillingFunnelCounts {
  readonly contractVersion: typeof BILLING_FUNNEL_CONTRACT_VERSION;
  readonly observedAt: string;
  readonly sourceWindow: typeof BILLING_FUNNEL_WINDOW;
  readonly checkout_shown: number;
  readonly checkout_started: number;
  readonly claim_attempted: number;
}

/** Pure: turn a name→count map into the company-state billing funnel shape. */
export function buildBillingFunnelCounts(
  counts: Readonly<Partial<Record<string, number>>>,
  observedAt: string
): BillingFunnelCounts {
  const sum = (names: readonly string[]) =>
    names.reduce((total, name) => total + (counts[name] ?? 0), 0);
  return {
    contractVersion: BILLING_FUNNEL_CONTRACT_VERSION,
    observedAt,
    sourceWindow: BILLING_FUNNEL_WINDOW,
    checkout_shown: sum(COMPANY_FUNNEL_EVENT_NAMES.checkout_shown),
    checkout_started: sum(COMPANY_FUNNEL_EVENT_NAMES.checkout_started),
    claim_attempted: sum(COMPANY_FUNNEL_EVENT_NAMES.claim_attempted),
  };
}
