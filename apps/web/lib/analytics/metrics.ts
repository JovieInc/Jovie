import type { DisplayReading } from './invariants';
/**
 * Canonical metrics layer — the single source of truth for every analytics
 * formula in Jovie.
 *
 * Every metric is defined exactly once here: name, precise definition, the
 * source table(s)/SQL fragment that produces it, its value type, and its
 * unit. All surfaces (dashboard, public profile, audience sidebar, tour
 * dates) consume from this layer; no surface computes its own aggregates or
 * derived rates.
 *
 * Rules enforced by `tests/unit/analytics-metrics-layer-guard.test.ts`:
 * - Raw SQL aggregates over analytics event tables (`click_events`,
 *   `daily_profile_views`, `notification_subscriptions`) may not be added
 *   outside the baselined query files.
 * - Derived rates (CTR, capture rate, any `(a / b) * 100`) may not be
 *   computed ad-hoc in handlers or components — import the derivation
 *   helpers below instead.
 *
 * Display labels/tooltips for the dashboard read from
 * `lib/analytics/metric-definitions.ts`, which is itself derived from this
 * module.
 *
 * Product optimization contracts (JOV-INV-012) must use this layer plus
 * model-experiments, audience events, YouTube packaging experiments, and
 * release-to-revenue attribution. Do not add a parallel analytics stack.
 */

export function firstWeekOpenSql(drizzleSql: typeof import('drizzle-orm').sql) {
  return drizzleSql`EXISTS (
  SELECT 1 FROM daily_profile_views v WHERE v.creator_profile_id = c.id
    AND v.view_date BETWEEN c.claimed_at::date AND c.deadline::date
    AND v.updated_at > c.claimed_at
)`;
}

/** How a metric's value is produced. */
export type MetricValueType = 'count' | 'rate';

/** The unit a metric is expressed in. */
export type MetricUnit = 'views' | 'people' | 'clicks' | 'percent';

/**
 * Version of the metric DEFINITIONS (identity, formula, source semantics).
 * Bump when a definition changes meaning so evidence receipts
 * (lib/analytics/evidence-receipt.ts) can distinguish old values from new.
 */
export const METRICS_CONTRACT_VERSION = 'analytics.metrics/v2' as const;

export interface CanonicalMetricDefinition {
  /** Human-readable canonical name. */
  readonly label: string;
  /** One-line plain-language definition. */
  readonly definition: string;
  /**
   * Source table(s) / SQL fragment that produces this metric. For derived
   * rates, the formula in terms of other canonical metrics.
   */
  readonly source: string;
  readonly valueType: MetricValueType;
  readonly unit: MetricUnit;
  /** Definition version — carried on every evidence receipt for this metric. */
  readonly version: string;
}

/** Every canonical analytics metric key. */
export type CanonicalMetricKey =
  | 'profile_views'
  | 'unique_views'
  | 'unique_users'
  | 'total_clicks'
  | 'listen_clicks'
  | 'social_clicks'
  | 'tip_link_visits'
  | 'ticket_clicks'
  | 'subscribers'
  | 'identified_users'
  | 'ctr'
  | 'capture_rate'
  | 'normal_item_purchase_rate'
  | 'active_drop_purchase_rate'
  | 'terminal_page_signup_rate'
  | 'completed_card_signup_rate'
  | 'completed_drop_profile_signup_rate';

export const CANONICAL_METRICS: Record<
  CanonicalMetricKey,
  CanonicalMetricDefinition
> = {
  profile_views: {
    label: 'Profile Views',
    definition:
      'Total page visits, including repeat visits from the same person.',
    source:
      'daily_profile_views: SUM(view_count) WHERE creator_profile_id = :profileId AND view_date >= :startDate',
    valueType: 'count',
    unit: 'views',
    version: METRICS_CONTRACT_VERSION,
  },
  unique_views: {
    label: 'Unique Views',
    definition:
      'Distinct non-bot audience members/fingerprints active in the selected range.',
    source:
      'audience_members: COUNT(*) WHERE creator_profile_id = :profileId AND last_seen_at >= :startDate AND NOT (tags @> \'["bot"]\')',
    valueType: 'count',
    unit: 'people',
    version: METRICS_CONTRACT_VERSION,
  },
  unique_users: {
    label: 'Unique Visitors',
    definition:
      'Individual people who visited your profile, counted once per person.',
    source:
      'audience_members: COUNT(*) WHERE creator_profile_id = :profileId AND last_seen_at >= :startDate',
    valueType: 'count',
    unit: 'people',
    version: METRICS_CONTRACT_VERSION,
  },
  total_clicks: {
    label: 'Total Clicks',
    definition: 'All link clicks on your profile across the selected period.',
    source:
      'click_events: COUNT(*) WHERE creator_profile_id = :profileId AND is_bot = false AND created_at >= :startDate',
    valueType: 'count',
    unit: 'clicks',
    version: METRICS_CONTRACT_VERSION,
  },
  listen_clicks: {
    label: 'Listen Clicks',
    definition:
      'Clicks on streaming links (Spotify, Apple Music, etc.) from your profile.',
    source: "click_events: COUNT(*) … AND link_type = 'listen'",
    valueType: 'count',
    unit: 'clicks',
    version: METRICS_CONTRACT_VERSION,
  },
  social_clicks: {
    label: 'Social Clicks',
    definition: 'Clicks on social links from your profile.',
    source: "click_events: COUNT(*) … AND link_type = 'social'",
    valueType: 'count',
    unit: 'clicks',
    version: METRICS_CONTRACT_VERSION,
  },
  tip_link_visits: {
    label: 'Tip Link Visits',
    definition: 'Visits to your tipping page from your profile.',
    source: "click_events: COUNT(*) … AND link_type = 'tip'",
    valueType: 'count',
    unit: 'clicks',
    version: METRICS_CONTRACT_VERSION,
  },
  ticket_clicks: {
    label: 'Ticket Clicks',
    definition: 'Clicks on ticket links for a specific tour date.',
    source:
      "click_events: COUNT(*) WHERE metadata->>'contentType' = 'tour_date' AND metadata->>'contentId' = :tourDateId AND is_bot = false",
    valueType: 'count',
    unit: 'clicks',
    version: METRICS_CONTRACT_VERSION,
  },
  subscribers: {
    label: 'Followers',
    definition: 'People who opted in to notifications.',
    source:
      'notification_subscriptions: COUNT(*) WHERE creator_profile_id = :profileId AND created_at >= :startDate',
    valueType: 'count',
    unit: 'people',
    version: METRICS_CONTRACT_VERSION,
  },
  identified_users: {
    label: 'Identified Users',
    definition:
      'Visitors matched to a known fan record with an email or phone number.',
    source:
      'audience_members: COUNT(*) WHERE creator_profile_id = :profileId AND updated_at >= :startDate AND email IS NOT NULL',
    valueType: 'count',
    unit: 'people',
    version: METRICS_CONTRACT_VERSION,
  },
  ctr: {
    label: 'Click-Through Rate',
    definition:
      'Percentage of profile views that resulted in a link click (total clicks ÷ profile views).',
    source: 'derived: (total_clicks / profile_views) * 100',
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  capture_rate: {
    label: 'Capture Rate',
    definition:
      'Percentage of unique visitors who became followers (subscribers ÷ unique visitors).',
    source: 'derived: (subscribers / unique_users) * 100',
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  normal_item_purchase_rate: {
    label: 'Normal Item Purchase Rate',
    definition:
      'Percentage of unique normal-item asset visits that produced a completed purchase in the same reporting window.',
    source:
      "derived: limited-drop-funnel/v1 unique drop_purchase_completed sessions where item_mode = 'normal' / unique asset_page_viewed sessions where item_mode = 'normal'",
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  active_drop_purchase_rate: {
    label: 'Active Drop Purchase Rate',
    definition:
      'Percentage of unique active-drop asset visits that produced a completed purchase in the same reporting window.',
    source:
      "derived: limited-drop-funnel/v1 unique drop_purchase_completed sessions where item_mode = 'active_drop' / unique asset_page_viewed sessions where item_mode = 'active_drop'",
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  terminal_page_signup_rate: {
    label: 'Terminal Page Signup Rate',
    definition:
      'Percentage of unique visitors who reached an expired or sold-out drop page and then signed up on that terminal page.',
    source:
      "derived: limited-drop-funnel/v1 unique completed_drop_signup sessions where card_placement = 'terminal_page' / unique drop_terminal_reached sessions",
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  completed_card_signup_rate: {
    label: 'Completed Drop Card Signup Rate',
    definition:
      'Percentage of unique completed-drop profile-card exposures that produced a signup on that card.',
    source:
      "derived: limited-drop-funnel/v1 unique completed_drop_signup sessions where card_placement = 'completed_drop_profile' / unique completed_drop_card_exposure sessions",
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
  completed_drop_profile_signup_rate: {
    label: 'Completed Drop Profile Signup Rate',
    definition:
      'Percentage of eligible profile-card impressions that produced a completed-drop signup; used to compare completed-card experiment arms.',
    source:
      "derived: limited-drop-funnel/v1 unique completed_drop_signup sessions where card_placement = 'completed_drop_profile' / unique profile_card_impression sessions",
    valueType: 'rate',
    unit: 'percent',
    version: METRICS_CONTRACT_VERSION,
  },
};

// ─── Derived-rate helpers (the ONLY place rates are computed) ───────────

function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Generic percentage rate: (numerator / denominator) * 100, rounded.
 * Returns 0 when the denominator is not positive (no division by zero).
 */
export function computeRatePercent(
  numerator: number,
  denominator: number,
  decimals = 1
): number {
  if (!Number.isFinite(denominator) || denominator <= 0) return 0;
  if (!Number.isFinite(numerator)) return 0;
  return roundToDecimals((numerator / denominator) * 100, decimals);
}

/**
 * Capture rate: percentage of unique visitors who became followers.
 * Canonical formula: (subscribers / unique_users) * 100.
 */
export function computeCaptureRate(
  subscribers: number,
  uniqueUsers: number,
  decimals = 1
): number {
  return computeRatePercent(subscribers, uniqueUsers, decimals);
}

/**
 * Click-through rate: percentage of profile views that produced a click.
 * Canonical formula: (total_clicks / profile_views) * 100.
 */
export function computeCtr(
  totalClicks: number,
  profileViews: number,
  decimals = 1
): number {
  return computeRatePercent(totalClicks, profileViews, decimals);
}

/**
 * Share of total views that came from unique visitors.
 * Canonical formula: (unique_users / profile_views) * 100.
 */
export function computeUniqueVisitorShare(
  uniqueUsers: number,
  profileViews: number,
  decimals = 0
): number {
  return computeRatePercent(uniqueUsers, profileViews, decimals);
}

// Only pairs from the same click query are declared subsets. In particular,
// a visitor can take multiple actions and a subscriber can enter directly.
export const SCREEN_PAIRS = {
  audience: ['visits', 'latestActions'],
  visitor: ['visits', 'streamingClicks'],
  profile: ['profile_views', 'unique_users'],
  listen: ['total_clicks', 'listen_clicks'],
  tips: ['total_clicks', 'tip_link_visits'],
  tasks: ['activeTodoCount', 'waitingTaskCount'],
  home: ['pendingCount', 'waitingTaskCount'],
  library: ['totalClicks', 'last7DaysClicks'],
  billing: ['plan', 'isPro'],
  usage: ['used', 'limit'],
} as const;

type ScreenValues = {
  [K in (typeof SCREEN_PAIRS)[keyof typeof SCREEN_PAIRS][number]]: K extends 'plan'
    ? string
    : K extends 'isPro'
      ? boolean
      : number;
};

export function screenPair<K extends keyof typeof SCREEN_PAIRS>(
  screen: K,
  readings: {
    [F in (typeof SCREEN_PAIRS)[K][number]]: DisplayReading<ScreenValues[F]>;
  }
) {
  const fields: readonly (typeof SCREEN_PAIRS)[K][number][] =
    SCREEN_PAIRS[screen];
  return fields.map(field => readings[field]);
}
