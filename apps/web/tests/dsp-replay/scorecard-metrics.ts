/**
 * Metric arithmetic: build a metric, normalize it against its target, and the
 * small statistics every pillar needs. Pure functions, no I/O.
 *
 * Percentiles are not implemented here: the caller imports the one nearest-rank
 * owner (`scripts/lib/stats.mjs`), so a scorecard percentile can never drift
 * from company metric math.
 */

import { METRIC_SPECS } from './scorecard-spec';
import type { MetricSpec, MetricValue } from './scorecard-types';

const ZERO_TARGET_EPSILON = 1e-9;

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Normalized score in [0, 1.2]; a small headroom past target still counts. */
export function normalizeMetric(metric: MetricValue): number | null {
  if (!metric.measured || metric.value === null) return null;
  const { value, target, direction } = metric;
  if (direction === 'higher') {
    if (target <= 0) return value > 0 ? 1 : 0;
    return clamp(value / target, 0, 1.2);
  }
  if (value <= target) return 1.2;
  if (target <= ZERO_TARGET_EPSILON) return 0;
  return clamp(target / value, 0, 1.2);
}

export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

export function metric(
  spec: MetricSpec,
  value: number | null,
  note?: string
): MetricValue {
  return {
    value,
    target: spec.target,
    direction: spec.direction,
    measured: value !== null && Number.isFinite(value),
    ...(note ? { note } : {}),
  };
}

export function metricSpec(id: string): MetricSpec {
  const found = METRIC_SPECS.find(entry => entry.id === id);
  if (!found) throw new Error(`Unknown metric ${id}`);
  return found;
}
