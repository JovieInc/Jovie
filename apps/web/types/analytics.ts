/**
 * Time range for analytics queries.
 * Note: 'all' is capped at 1 year (365 days) for performance reasons.
 */
export type AnalyticsRange = '1d' | '7d' | '30d' | '90d' | 'all';

export type DashboardAnalyticsView = 'traffic' | 'full';

export type AnalyticsCityRow = {
  city: string;
  count: number;
};

export type AnalyticsCountryRow = {
  country: string;
  count: number;
};

export type AnalyticsReferrerRow = {
  referrer: string;
  count: number;
};

export type AnalyticsLinkRow = {
  id: string;
  url: string;
  clicks: number;
};

export interface TourDateAnalyticsData {
  ticketClicks: number;
  topCities: AnalyticsCityRow[];
  topReferrers: AnalyticsReferrerRow[];
}

export type DashboardAnalyticsResponse = {
  profile_views: number;
  /** Distinct non-bot audience members/fingerprints active in the selected range. */
  unique_views?: number;
  unique_users?: number;
  listen_clicks?: number;
  subscribers?: number;
  identified_users?: number;
  /** Capture rate: (subscribers / unique_users) * 100, as a percentage */
  capture_rate?: number;
  top_cities: AnalyticsCityRow[];
  top_countries: AnalyticsCountryRow[];
  top_referrers: AnalyticsReferrerRow[];
  top_links?: AnalyticsLinkRow[];
  /** Non-bot clicks by OS in the selected range; missing OS is Unknown. */
  top_operating_systems?: { os: string; count: number }[];
  total_clicks?: number;
  spotify_clicks?: number;
  social_clicks?: number;
  tip_link_visits?: number;
  recent_clicks?: number;
  view?: DashboardAnalyticsView;
  /**
   * Versioned evidence receipts (JOV-6582, contract `analytics.evidence-receipt/v1`).
   * Additive: legacy consumers ignore it; receipt-aware consumers (dashboard,
   * agents) read window/freshness/availability from here instead of re-deriving.
   */
  evidence?: import('@/lib/analytics/evidence-receipt').EvidenceReceiptSet;
};

export interface ReleaseResults {
  readonly timeZone: string;
  readonly throughDay: number;
  readonly complete: boolean;
  readonly taps: readonly {
    readonly provider: string;
    readonly taps: number;
  }[];
}
