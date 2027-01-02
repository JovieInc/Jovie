/**
 * Dashboard analytics metric display definitions — labels, one-line
 * definitions, and invariant guards used across analytics UIs.
 *
 * Labels and definitions are DERIVED from the canonical metrics layer
 * (`lib/analytics/metrics.ts`), which is the single source of truth for
 * every metric's name, definition, source SQL, type, and unit. This module
 * only narrows that record to the dashboard's metric subset and adds
 * display-time guards.
 */

import { CANONICAL_METRICS } from '@/lib/analytics/metrics';
import { SCREEN_PAIRS } from './invariants';

export interface MetricDefinition {
  readonly label: string;
  /** One-line plain-language definition shown in tooltip/help UI. */
  readonly definition: string;
}

/** All dashboard analytics metric keys (subset of CanonicalMetricKey). */
export type DashboardMetricKey =
  | 'profile_views'
  | 'unique_users'
  | 'subscribers'
  | 'capture_rate'
  | 'listen_clicks'
  | 'identified_users'
  | 'total_clicks'
  | 'tip_link_visits';

const DASHBOARD_METRIC_KEYS: readonly DashboardMetricKey[] = [
  'profile_views',
  'unique_users',
  'subscribers',
  'capture_rate',
  'listen_clicks',
  'identified_users',
  'total_clicks',
  'tip_link_visits',
];

export const METRIC_DEFINITIONS: Record<DashboardMetricKey, MetricDefinition> =
  Object.fromEntries(
    DASHBOARD_METRIC_KEYS.map(key => [
      key,
      {
        label: CANONICAL_METRICS[key].label,
        definition: CANONICAL_METRICS[key].definition,
      },
    ])
  ) as Record<DashboardMetricKey, MetricDefinition>;

// Only the filtered click streams have a shared parent. The query uses
// different clocks for last seen, identified and subscribed populations.
export function getContradictoryMetrics(
  metrics: Partial<Record<DashboardMetricKey, number>>
): ReadonlySet<DashboardMetricKey> {
  const suspect = new Set<DashboardMetricKey>();
  for (const [parent, child] of [SCREEN_PAIRS.listen, SCREEN_PAIRS.tips]) {
    const total = metrics[parent];
    const count = metrics[child];
    if (total !== undefined && count !== undefined && count > total)
      suspect.add(child);
  }
  const rate = metrics.capture_rate;
  if (rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 100))
    suspect.add('capture_rate');
  return suspect;
}

/**
 * Returns true when a metric value should display as an explicit empty state
 * rather than the raw number.
 *
 * A metric is "empty" when it's zero AND none of its upstream funnel metrics
 * are non-zero (to avoid the contradiction of "0 views but 4 clicks").
 */
export function isMetricEmpty(
  key: DashboardMetricKey,
  metrics: {
    readonly profile_views?: number;
    readonly unique_users?: number;
    readonly subscribers?: number;
    readonly listen_clicks?: number;
    readonly total_clicks?: number;
    readonly identified_users?: number;
    readonly capture_rate?: number;
    readonly tip_link_visits?: number;
  }
): boolean {
  const v = metrics[key];
  if (v === undefined || v === null || v > 0) return false;

  // profile_views: no upstream — always a genuine zero
  if (key === 'profile_views') return v === 0;

  // downstream metrics: only mark empty if their upstream is also zero
  // (prevents "No unique visitors yet" when profile_views > 0 but unique = 0)
  const views = metrics.profile_views;
  const unique = metrics.unique_users;

  if (key === 'unique_users') return views === 0;
  if (key === 'subscribers') return unique === 0;
  if (key === 'capture_rate') return unique === 0;
  if (key === 'listen_clicks') return views === 0;
  if (key === 'total_clicks') return views === 0;
  if (key === 'identified_users') return unique === 0;
  if (key === 'tip_link_visits') return views === 0;

  return false;
}

/** Empty-state label for each metric (shown in place of the number). */
export const METRIC_EMPTY_LABELS: Record<DashboardMetricKey, string> = {
  profile_views: 'No views yet',
  unique_users: 'No visitors yet',
  subscribers: 'No followers yet',
  capture_rate: '—',
  listen_clicks: 'No listen clicks yet',
  identified_users: 'No identified users yet',
  total_clicks: 'No clicks yet',
  tip_link_visits: 'No tip visits yet',
};
