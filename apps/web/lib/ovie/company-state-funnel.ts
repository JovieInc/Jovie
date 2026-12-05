import type { FounderFunnelData } from '@/lib/admin/founder-funnel';
import type { BillingFunnelCounts } from '@/lib/analytics/billing-funnel';
import type { SummerFunnelResponse } from '@/lib/analytics/signup-funnel.server';

/** Mirrors PRODUCT_FRESHNESS_MS; kept local to avoid an import cycle. */
const FUNNEL_FRESHNESS_MS = 30 * 60_000;

interface FunnelMetric {
  readonly value: number | null;
  readonly status: 'green' | 'red' | 'unknown';
  readonly observedAt: string | null;
  readonly source: string;
  readonly sourceRevision: string | null;
  readonly sourceWindow: string;
  readonly freshnessBudgetMs: number;
  readonly semantics: 'estimated' | 'exact';
  readonly confidence: 'high' | 'medium' | 'low' | 'none';
}

export interface CompanyFunnelMetrics {
  readonly visits: FunnelMetric;
  readonly eligible_entries: FunnelMetric;
  readonly onboarding_starts: FunnelMetric;
  readonly account_creation: FunnelMetric;
  readonly claim_shown: FunnelMetric;
  readonly claim_attempted: FunnelMetric;
  readonly claim_completed: FunnelMetric;
  readonly checkout_shown: FunnelMetric;
  readonly checkout_started: FunnelMetric;
  readonly paid: FunnelMetric;
  readonly activated: FunnelMetric;
}

function countStep(report: SummerFunnelResponse, step: string): number | null {
  const funnel = report.windows['7d'].funnels.find(
    item => item.funnelId === 'artist_signup'
  );
  return funnel?.steps.find(item => item.step === step)?.count ?? null;
}

function founderCount(report: FounderFunnelData, key: string): number | null {
  return report.errors.length > 0
    ? null
    : (report.stages.find(stage => stage.key === key)?.count ?? null);
}

function productMetric(
  value: number | null,
  source: string,
  options: {
    readonly observedAt: string | null;
    readonly sourceRevision: string | null;
    readonly sourceWindow: string;
  }
): FunnelMetric {
  return {
    value,
    status: value === null ? 'unknown' : 'green',
    observedAt: options.observedAt,
    source,
    sourceRevision: options.sourceRevision,
    sourceWindow: options.sourceWindow,
    freshnessBudgetMs: FUNNEL_FRESHNESS_MS,
    semantics: 'exact',
    confidence: value === null ? 'none' : 'high',
  };
}

/** Product funnel metrics for company-state, including durable billing counts. */
export function buildCompanyFunnel(input: {
  readonly signupFunnel: SummerFunnelResponse;
  readonly founderFunnel: FounderFunnelData;
  readonly billingFunnel?: BillingFunnelCounts | null;
}): CompanyFunnelMetrics {
  const observedAt = input.signupFunnel.observedAt;
  const signupRevision = input.signupFunnel.contractVersion;
  const metric = (
    value: number | null,
    source: string,
    options?: {
      readonly observedAt?: string | null;
      readonly sourceRevision?: string | null;
      readonly sourceWindow?: string;
    }
  ) =>
    productMetric(value, source, {
      observedAt: options?.observedAt ?? observedAt,
      sourceRevision: options?.sourceRevision ?? signupRevision,
      sourceWindow: options?.sourceWindow ?? 'rolling-7d',
    });
  const signupCount = (step: string) =>
    metric(countStep(input.signupFunnel, step), 'signup-funnel');
  const founderMetric = (key: string) =>
    metric(founderCount(input.founderFunnel, key), 'founder-funnel');
  const billing = input.billingFunnel ?? null;
  const billingMetric = (
    value: number | null,
    source:
      | 'billing-funnel:checkout-shown'
      | 'billing-funnel:checkout-started'
      | 'signup-funnel:claim-attempted'
  ) =>
    metric(value, source, {
      observedAt: billing?.observedAt ?? null,
      sourceRevision: billing?.contractVersion ?? null,
      sourceWindow: billing?.sourceWindow ?? 'rolling-7d',
    });
  return {
    visits: signupCount('landing_view'),
    eligible_entries: signupCount('cta_click'),
    onboarding_starts: signupCount('onboarding_started'),
    account_creation: founderMetric('accounts_created'),
    // No durable claim-shown ledger yet; leave unknown rather than fake zero.
    claim_shown: metric(null, 'signup-funnel:claim-shown'),
    claim_attempted: billingMetric(
      billing ? billing.claim_attempted : null,
      'signup-funnel:claim-attempted'
    ),
    claim_completed: signupCount('claim_complete'),
    checkout_shown: billingMetric(
      billing ? billing.checkout_shown : null,
      'billing-funnel:checkout-shown'
    ),
    checkout_started: billingMetric(
      billing ? billing.checkout_started : null,
      'billing-funnel:checkout-started'
    ),
    paid: founderMetric('paid'),
    activated: founderMetric('onboarding_complete'),
  };
}
