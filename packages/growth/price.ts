import { sampleBeta, seededRandom, validateCounts } from './posterior';
import type { ChannelKind, ChannelSpec, Tenant } from './types';

/** Initial modeling priors. Alpha and beta are paid/failed pseudo-counts. */
const priors: Record<
  ChannelKind,
  { alpha: number; beta: number; incremental: number }
> = {
  owned: { alpha: 2, beta: 18, incremental: 0.6 },
  referral: { alpha: 3, beta: 17, incremental: 0.8 },
  outbound: { alpha: 2, beta: 18, incremental: 0.8 },
  'organic-search': { alpha: 2, beta: 18, incremental: 0.75 },
  social: { alpha: 1, beta: 19, incremental: 0.7 },
  email: { alpha: 2, beta: 18, incremental: 0.5 },
  'ads-retargeting': { alpha: 2, beta: 18, incremental: 0.35 },
  'ads-prospecting': { alpha: 1, beta: 19, incremental: 0.7 },
};

const SAMPLE_COUNT = 2048;

export interface LedgerSlice {
  tenant: Tenant;
  channel: ChannelSpec;
  /** Mature activated cohort and its attributed paid count. */
  activated: number;
  paid: number;
  /** Non-cash acquisition cost in USD, including allocated labor. */
  nonCashCostUsd: number;
  /** Supply the billed price from the canonical plan price config in the caller. */
  planPriceUsd: number;
  stripeFeePerPaidMonthUsd: number;
  aiComputePerPaidMonthUsd?: number;
  infraPerPaidMonthUsd?: number;
  /** Measured incremental fraction from a go-dark experiment, when available. */
  goDarkIncrementality?: number;
  /** Paid conversions reported by the platform for the same cohort/window. */
  platformPaid?: number;
  seed: number;
}

function monthlyCost(measured: number | undefined, assumed: number) {
  return { usd: measured ?? assumed, assumed: measured === undefined };
}

export function price(slice: LedgerSlice) {
  const {
    activated,
    paid,
    channel,
    nonCashCostUsd,
    planPriceUsd,
    stripeFeePerPaidMonthUsd,
    platformPaid,
  } = slice;
  validateCounts(paid, activated);

  const random = seededRandom(slice.seed);
  const prior = priors[channel.kind];
  const incrementality = slice.goDarkIncrementality ?? prior.incremental;
  if (
    !Number.isFinite(incrementality) ||
    incrementality < 0 ||
    incrementality > 1
  ) {
    throw new RangeError('incrementality must be between 0 and 1');
  }

  const aiCompute = monthlyCost(slice.aiComputePerPaidMonthUsd, 1.5);
  const infra = monthlyCost(slice.infraPerPaidMonthUsd, 0.3);
  const cashCost = channel.cashSpend;
  const loadedCost = cashCost + nonCashCostUsd;
  for (const amount of [
    cashCost,
    nonCashCostUsd,
    planPriceUsd,
    stripeFeePerPaidMonthUsd,
    aiCompute.usd,
    infra.usd,
    platformPaid ?? 0,
  ]) {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError(
        'ledger amounts and platform counts must be finite and nonnegative'
      );
    }
  }

  const contributionPerPaidMonth =
    planPriceUsd - stripeFeePerPaidMonthUsd - aiCompute.usd - infra.usd;
  const alpha = prior.alpha + paid;
  const beta = prior.beta + activated - paid;
  const incrementalPaid =
    ((activated * alpha) / (alpha + beta)) * incrementality;

  // Push the conversion-rate posterior through loaded CAC / monthly margin.
  // Null represents a draw with no finite payback and remains in the CDF denominator.
  const paybackMonths: readonly (number | null)[] = Object.freeze(
    Array.from({ length: SAMPLE_COUNT }, () => {
      const paidDraw =
        activated * sampleBeta(alpha, beta, random) * incrementality;
      if (paidDraw === 0 || contributionPerPaidMonth <= 0) return null;
      const months = loadedCost / paidDraw / contributionPerPaidMonth;
      return Number.isFinite(months) ? months : null;
    })
  );

  return {
    incrementalPaid,
    cashCac: incrementalPaid > 0 ? cashCost / incrementalPaid : null,
    loadedCac: incrementalPaid > 0 ? loadedCost / incrementalPaid : null,
    contributionPerPaidMonth,
    monthlyCosts: { aiCompute, infra, stripeFeeUsd: stripeFeePerPaidMonthUsd },
    incrementality: {
      factor: incrementality,
      assumed: slice.goDarkIncrementality === undefined,
    },
    paybackMonths,
    pPaybackLe(months: number) {
      return (
        paybackMonths.filter(draw => draw !== null && draw <= months).length /
        SAMPLE_COUNT
      );
    },
    costPerActivation: activated > 0 ? loadedCost / activated : null,
    platformDriftRatio:
      platformPaid !== undefined && paid > 0 ? platformPaid / paid : null,
  };
}

/** Additional loaded acquisition cost per additional incremental paid customer. */
export function marginalCac(baseline: LedgerSlice, next: LedgerSlice) {
  const additionalPaid =
    price(next).incrementalPaid - price(baseline).incrementalPaid;
  if (additionalPaid <= 0) return null;
  const additionalCost =
    next.channel.cashSpend +
    next.nonCashCostUsd -
    (baseline.channel.cashSpend + baseline.nonCashCostUsd);
  return additionalCost / additionalPaid;
}
