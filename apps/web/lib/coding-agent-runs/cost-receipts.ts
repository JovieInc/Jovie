/** Cost receipts + cost per verified outcome (JOV-8705, JOV-16952). See module exports. */

import { formatUsd } from '@/lib/admin/format';

export const COST_RECEIPTS_SCHEMA =
  'jovie-cost-per-verified-outcome/v1' as const;

export const COST_CATEGORIES = [
  'execution',
  'retry',
  'failure',
  'review',
  'compute',
] as const;

export type CostCategory = (typeof COST_CATEGORIES)[number];

export type SpendClassificationStatus = 'measured' | 'estimated' | 'unknown';

export type CostScoreboardStatus =
  | 'green'
  | 'red'
  | 'measurement_gap'
  | 'stale'
  | 'insufficient_sample';

export interface SpendClassification {
  readonly status: SpendClassificationStatus;
  readonly usd: number | null;
  readonly explicitZero: boolean;
  readonly reason: string | null;
}

export interface CostReceiptEntry {
  readonly id?: string | null;
  readonly outcomeLabel: string;
  readonly costSource?: string | null;
  readonly costUsd?: number | null;
  readonly usageObserved?: boolean;
  readonly explicitZeroReason?: string | null;
  readonly category?: CostCategory;
  readonly runKind?:
    | 'execution'
    | 'retry'
    | 'review'
    | 'compute'
    | string
    | null;
  readonly attemptNumber?: number | null;
  readonly reviewCostUsd?: number | null;
  readonly reviewCostSource?: string | null;
  readonly reviewUsageObserved?: boolean;
  readonly computeCostUsd?: number | null;
  readonly computeCostSource?: string | null;
  readonly computeUsageObserved?: boolean;
  readonly verifiedOutcomeId?: string | null;
  readonly prUrl?: string | null;
  readonly prNumber?: number | null;
}

export interface CostReceiptSummaryOptions {
  readonly fresh?: boolean;
  readonly stale?: boolean;
  readonly targetMaxUsdPerOutcome?: number | null;
  readonly minVerifiedOutcomes?: number;
}

export interface CostPerVerifiedOutcomeSummary {
  readonly schema: typeof COST_RECEIPTS_SCHEMA;
  readonly totalEntries: number;
  readonly verifiedOutcomeCount: number;
  readonly measuredTotalUsd: number | null;
  readonly breakdownUsd: Record<CostCategory, number>;
  readonly measuredEntryCount: number;
  readonly explicitZeroSpendCount: number;
  readonly unknownSpend: {
    readonly count: number;
    readonly byCategory: Record<CostCategory, number>;
    readonly entryIds: readonly string[];
  };
  readonly estimatedSpend: {
    readonly count: number;
    readonly totalUsd: number;
    readonly byCategory: Record<CostCategory, number>;
  };
  readonly measuredCostPerVerifiedOutcomeUsd: number | null;
  readonly completeCostPerVerifiedOutcomeUsd: number | null;
  readonly isLowerBoundOnly: boolean;
  readonly completeness:
    | 'complete'
    | 'partial_unknown_spend'
    | 'partial_estimated_spend'
    | 'no_verified_outcomes';
  readonly scoreboard: {
    readonly key: 'cost_per_verified_outcome';
    readonly status: CostScoreboardStatus;
    readonly trustworthy: boolean;
    readonly reprioritizeTeam: boolean;
    readonly action:
      | 'none'
      | 'reprioritize'
      | 'fix_measurement'
      | 'wait_for_sample';
    readonly reasons: readonly string[];
  };
}

const FAILURE_OUTCOMES = new Set(['failed', 'reverted', 'abandoned']);
const VERIFIED_OUTCOMES = new Set(['landed', 'verified']);

function zeroByCategory(): Record<CostCategory, number> {
  return {
    execution: 0,
    retry: 0,
    failure: 0,
    review: 0,
    compute: 0,
  };
}

/**
 * Classify a single spend field without ever turning missing usage into $0.
 */
export function classifySpendAmount(input: {
  readonly costSource?: string | null;
  readonly costUsd?: number | null;
  readonly usageObserved?: boolean;
  readonly explicitZeroReason?: string | null;
}): SpendClassification {
  if (input.usageObserved === false) {
    return {
      status: 'unknown',
      usd: null,
      explicitZero: false,
      reason: 'usage_not_observed',
    };
  }
  const source = String(input.costSource ?? '')
    .trim()
    .toLowerCase();
  if (!source || source === 'unknown' || source === 'missing') {
    return {
      status: 'unknown',
      usd: null,
      explicitZero: false,
      reason: 'missing_cost_source',
    };
  }
  const raw = input.costUsd;
  if (
    raw == null ||
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    raw < 0
  ) {
    return {
      status: 'unknown',
      usd: null,
      explicitZero: false,
      reason: raw == null ? 'missing_cost_usd' : 'invalid_cost_usd',
    };
  }
  if (source === 'estimated') {
    return {
      status: 'estimated',
      usd: raw,
      explicitZero: false,
      reason: null,
    };
  }
  if (source !== 'actual' && source !== 'measured') {
    return {
      status: 'unknown',
      usd: null,
      explicitZero: false,
      reason: `unrecognized_cost_source:${source}`,
    };
  }
  return {
    status: 'measured',
    usd: raw,
    explicitZero: raw === 0,
    reason: raw === 0 ? (input.explicitZeroReason ?? 'verified_zero') : null,
  };
}

/** Resolve the primary cost bucket for a run entry. */
export function resolveCostCategory(entry: CostReceiptEntry): CostCategory {
  if (entry.category && COST_CATEGORIES.includes(entry.category)) {
    return entry.category;
  }
  const kind = String(entry.runKind ?? '')
    .trim()
    .toLowerCase();
  if (kind === 'review') return 'review';
  if (kind === 'compute') return 'compute';
  if (FAILURE_OUTCOMES.has(String(entry.outcomeLabel ?? '').toLowerCase())) {
    return 'failure';
  }
  if (
    kind === 'retry' ||
    (entry.attemptNumber != null && entry.attemptNumber > 1)
  ) {
    return 'retry';
  }
  return 'execution';
}

function outcomeKey(entry: CostReceiptEntry, index: number): string {
  if (
    typeof entry.verifiedOutcomeId === 'string' &&
    entry.verifiedOutcomeId.trim()
  ) {
    return entry.verifiedOutcomeId.trim();
  }
  if (typeof entry.prUrl === 'string' && entry.prUrl.trim()) {
    return entry.prUrl.trim();
  }
  if (entry.prNumber != null && Number.isSafeInteger(entry.prNumber)) {
    return `pr#${entry.prNumber}`;
  }
  return `row#${entry.id ?? index}`;
}

/**
 * Summarize all-in cost per verified outcome across execution, retries,
 * failures, reviews, and compute while keeping unknown and estimated spend
 * strictly separate from measured spend.
 */
export function summarizeCostPerVerifiedOutcome(
  entries: readonly CostReceiptEntry[],
  options: CostReceiptSummaryOptions = {}
): CostPerVerifiedOutcomeSummary {
  const breakdownUsd = zeroByCategory();
  const unknownByCategory = zeroByCategory();
  const estimatedByCategory = zeroByCategory();
  const unknownEntryIds: string[] = [];
  const verifiedOutcomeKeys = new Set<string>();

  let measuredEntryCount = 0;
  let explicitZeroSpendCount = 0;
  let unknownSpendCount = 0;
  let estimatedSpendCount = 0;
  let estimatedTotalUsd = 0;

  const recordComponent = (
    category: CostCategory,
    entryId: string,
    classification: SpendClassification
  ) => {
    if (classification.status === 'measured' && classification.usd !== null) {
      breakdownUsd[category] += classification.usd;
      measuredEntryCount += 1;
      if (classification.explicitZero) explicitZeroSpendCount += 1;
    } else if (
      classification.status === 'estimated' &&
      classification.usd !== null
    ) {
      estimatedSpendCount += 1;
      estimatedTotalUsd += classification.usd;
      estimatedByCategory[category] += 1;
    } else {
      unknownSpendCount += 1;
      unknownByCategory[category] += 1;
      unknownEntryIds.push(entryId);
    }
  };

  entries.forEach((entry, index) => {
    const entryId = entry.id ?? `entry-${index}`;
    const primaryCategory = resolveCostCategory(entry);
    const outcome = String(entry.outcomeLabel ?? '').toLowerCase();
    if (VERIFIED_OUTCOMES.has(outcome)) {
      verifiedOutcomeKeys.add(outcomeKey(entry, index));
    }

    recordComponent(
      primaryCategory,
      entryId,
      classifySpendAmount({
        costSource: entry.costSource,
        costUsd: entry.costUsd,
        usageObserved: entry.usageObserved,
        explicitZeroReason: entry.explicitZeroReason,
      })
    );

    if (
      entry.reviewCostUsd !== undefined ||
      entry.reviewCostSource !== undefined ||
      entry.reviewUsageObserved !== undefined
    ) {
      recordComponent(
        'review',
        `${entryId}:review`,
        classifySpendAmount({
          costSource: entry.reviewCostSource ?? entry.costSource ?? 'actual',
          costUsd: entry.reviewCostUsd,
          usageObserved: entry.reviewUsageObserved,
        })
      );
    }

    if (
      entry.computeCostUsd !== undefined ||
      entry.computeCostSource !== undefined ||
      entry.computeUsageObserved !== undefined
    ) {
      recordComponent(
        'compute',
        `${entryId}:compute`,
        classifySpendAmount({
          costSource: entry.computeCostSource ?? entry.costSource ?? 'actual',
          costUsd: entry.computeCostUsd,
          usageObserved: entry.computeUsageObserved,
        })
      );
    }
  });

  const verifiedOutcomeCount = verifiedOutcomeKeys.size;
  const measuredTotalUsd =
    measuredEntryCount > 0
      ? breakdownUsd.execution +
        breakdownUsd.retry +
        breakdownUsd.failure +
        breakdownUsd.review +
        breakdownUsd.compute
      : null;

  const hasUnknown = unknownSpendCount > 0;
  const hasEstimated = estimatedSpendCount > 0;
  const spendComplete = !hasUnknown && !hasEstimated && measuredEntryCount > 0;

  const measuredCostPerVerifiedOutcomeUsd =
    verifiedOutcomeCount > 0 && measuredTotalUsd !== null
      ? measuredTotalUsd / verifiedOutcomeCount
      : null;
  const completeCostPerVerifiedOutcomeUsd =
    verifiedOutcomeCount > 0 && spendComplete && measuredTotalUsd !== null
      ? measuredTotalUsd / verifiedOutcomeCount
      : null;

  const completeness =
    verifiedOutcomeCount === 0
      ? 'no_verified_outcomes'
      : hasUnknown
        ? 'partial_unknown_spend'
        : hasEstimated
          ? 'partial_estimated_spend'
          : 'complete';

  const fresh = options.fresh ?? true;
  const stale = options.stale ?? false;
  const minVerifiedOutcomes = options.minVerifiedOutcomes ?? 1;
  const targetMax = options.targetMaxUsdPerOutcome ?? null;

  const reasons: string[] = [];
  if (hasUnknown) {
    reasons.push(
      `${unknownSpendCount} spend component(s) have unknown/missing usage (kept separate from $0)`
    );
  }
  if (hasEstimated) {
    reasons.push(
      `${estimatedSpendCount} spend component(s) are estimated (${formatUsd(estimatedTotalUsd)} kept separate from measured spend)`
    );
  }

  let scoreboardStatus: CostScoreboardStatus;
  let trustworthy: boolean;
  let reprioritizeTeam: boolean;
  let action: 'none' | 'reprioritize' | 'fix_measurement' | 'wait_for_sample';

  if (hasUnknown || hasEstimated) {
    scoreboardStatus = 'measurement_gap';
    trustworthy = false;
    reprioritizeTeam = false;
    action = 'fix_measurement';
  } else if (!fresh) {
    scoreboardStatus = stale ? 'stale' : 'measurement_gap';
    trustworthy = false;
    reprioritizeTeam = false;
    action = 'fix_measurement';
    reasons.push(
      stale
        ? 'cost receipt feed is stale'
        : 'cost receipt observation time missing'
    );
  } else if (verifiedOutcomeCount < minVerifiedOutcomes) {
    scoreboardStatus = 'insufficient_sample';
    trustworthy = true;
    reprioritizeTeam = false;
    action = 'wait_for_sample';
    reasons.push(
      `verified outcomes ${verifiedOutcomeCount} below minimum ${minVerifiedOutcomes}`
    );
  } else if (
    targetMax != null &&
    completeCostPerVerifiedOutcomeUsd !== null &&
    completeCostPerVerifiedOutcomeUsd > targetMax
  ) {
    scoreboardStatus = 'red';
    trustworthy = true;
    reprioritizeTeam = true;
    action = 'reprioritize';
    reasons.push(
      `complete cost per verified outcome ${formatUsd(completeCostPerVerifiedOutcomeUsd)} exceeds target ${formatUsd(targetMax)}`
    );
  } else {
    scoreboardStatus = 'green';
    trustworthy = true;
    reprioritizeTeam = false;
    action = 'none';
  }

  return {
    schema: COST_RECEIPTS_SCHEMA,
    totalEntries: entries.length,
    verifiedOutcomeCount,
    measuredTotalUsd,
    breakdownUsd,
    measuredEntryCount,
    explicitZeroSpendCount,
    unknownSpend: {
      count: unknownSpendCount,
      byCategory: unknownByCategory,
      entryIds: unknownEntryIds,
    },
    estimatedSpend: {
      count: estimatedSpendCount,
      totalUsd: estimatedTotalUsd,
      byCategory: estimatedByCategory,
    },
    measuredCostPerVerifiedOutcomeUsd,
    completeCostPerVerifiedOutcomeUsd,
    isLowerBoundOnly:
      measuredCostPerVerifiedOutcomeUsd !== null &&
      completeCostPerVerifiedOutcomeUsd === null,
    completeness,
    scoreboard: {
      key: 'cost_per_verified_outcome',
      status: scoreboardStatus,
      trustworthy,
      reprioritizeTeam,
      action,
      reasons,
    },
  };
}
