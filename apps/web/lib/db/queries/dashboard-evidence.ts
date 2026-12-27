import {
  buildEvidenceReceiptSet,
  buildMetricReceipt,
  certifiedRateOrUnavailable,
  type EvidenceAvailability,
  type EvidenceLimitationCode,
  type MetricReceipt,
  measuredAvailability,
  resolveEvidenceWindow,
} from '@/lib/analytics/evidence-receipt';

export function dashboardEvidence({
  profileId,
  now,
  rangeStart,
  hasDailyProfileViews,
  totalViews,
  totalClicks,
  subscribers,
  uniqueUsers,
}: {
  profileId: string;
  now: Date;
  rangeStart: Date | null;
  hasDailyProfileViews: boolean;
  totalViews: number;
  totalClicks: number;
  subscribers: number;
  uniqueUsers: number;
}) {
  // Missing Daily profile views = the view source is unavailable. The value
  // must NOT read as a measured zero (JOV-6582: missing source returns a
  // typed state, a successfully measured zero remains zero).
  const viewsAvailability: EvidenceAvailability = hasDailyProfileViews
    ? 'measured_zero'
    : 'unavailable';
  const viewsLimitations: EvidenceLimitationCode[] = hasDailyProfileViews
    ? ['source_grain_daily']
    : ['source_table_missing'];
  const evidenceContext = {
    profileId,
    rangeEnd: now,
    resolvedRangeStart: rangeStart,
    sourceWatermark: now,
  } as const;
  const evidenceWindow = resolveEvidenceWindow(now, rangeStart);

  const viewsLimitationDetail = hasDailyProfileViews
    ? 'Older daily totals can include unmarked automation because the buckets have no visitor identifiers. Profile views come from a date-bucketed source; the window lower bound is the start date (UTC), so values are not intraday-precise.'
    : 'Daily profile views source is missing; profile_views cannot be measured and the reported value is NOT a measured zero.';

  const metricReceipts: MetricReceipt[] = [
    buildMetricReceipt(
      {
        metric: 'profile_views',
        value: totalViews,
        grain: 'daily_bucket',
        availability: viewsAvailability,
        limitations: viewsLimitations,
        limitationDetail: viewsLimitationDetail,
      },
      evidenceContext,
      evidenceWindow
    ),
    buildMetricReceipt(
      {
        metric: 'unique_users',
        value: uniqueUsers,
        grain: 'member_snapshot',
        availability: measuredAvailability(uniqueUsers),
      },
      evidenceContext,
      evidenceWindow
    ),
    buildMetricReceipt(
      {
        metric: 'subscribers',
        value: subscribers,
        grain: 'event',
        availability: measuredAvailability(subscribers),
      },
      evidenceContext,
      evidenceWindow
    ),
    buildMetricReceipt(
      {
        metric: 'total_clicks',
        value: totalClicks,
        grain: 'event',
        availability: measuredAvailability(totalClicks),
      },
      evidenceContext,
      evidenceWindow
    ),
    // Rates are certified only when both sides were measured; unknown
    // denominators emit `unavailable` receipts, never a confident rate.
    certifiedRateOrUnavailable(
      'ctr',
      totalClicks,
      hasDailyProfileViews ? totalViews : null,
      evidenceContext,
      evidenceWindow
    ),
    certifiedRateOrUnavailable(
      'capture_rate',
      subscribers,
      uniqueUsers,
      evidenceContext,
      evidenceWindow
    ),
  ];

  return buildEvidenceReceiptSet(metricReceipts, evidenceContext);
}
