import { readAuthorizedDashboardAnalytics } from '@/lib/analytics/authorized-read';
import { readMeasuredDashboardCount } from '@/lib/analytics/evidence-receipt';
import { formatAnalyticsStageRate } from '@/lib/utils/analytics-growth';

export type MobileAudienceHighlightsStatTile = {
  readonly label: string;
  readonly value: number;
  readonly hint?: string;
};

export type MobileAudienceHighlightsResponse = {
  readonly rangeLabel: string;
  readonly heroLabel: string;
  readonly profileViewsByDay?: readonly number[];
  readonly heroValue: number;
  readonly heroDeltaLabel: string | null;
  readonly statTiles: readonly MobileAudienceHighlightsStatTile[];
  readonly chatPrompt: string;
};

function formatDeltaLabel(current: number, previous: number): string | null {
  if (previous <= 0) return null;
  const deltaPercent = Math.round(((current - previous) / previous) * 100);
  const sign = deltaPercent >= 0 ? '+' : '';
  return `${sign}${deltaPercent}% vs last week`;
}

function buildCaptureRateHint(
  subscribers: number,
  uniqueUsers: number
): string | undefined {
  const rate = formatAnalyticsStageRate(subscribers, uniqueUsers);
  return rate ? `${rate} of fans` : undefined;
}

/**
 * Condensed audience analytics for the iOS read-only highlights surface.
 * Uses 7-day traffic metrics with a simple week-over-week hero delta.
 */
export async function buildMobileAudienceHighlights(
  clerkUserId: string
): Promise<MobileAudienceHighlightsResponse> {
  const currentWeek = await readAuthorizedDashboardAnalytics({
    userId: clerkUserId,
    range: '7d',
    view: 'traffic',
    includeProfileViewDays: true,
  });
  const days = currentWeek.profileViewDays;
  const profileViewsByDay = days?.slice(-7);
  const sum = (values: readonly number[]) =>
    values.reduce((total, count) => total + count, 0);
  const currentViews = profileViewsByDay
    ? sum(profileViewsByDay)
    : readMeasuredDashboardCount(currentWeek.analytics, 'profile_views');
  if (currentViews === undefined) throw new Error('Profile views unavailable');
  const heroDeltaLabel =
    days?.length === 14
      ? formatDeltaLabel(currentViews, sum(days.slice(0, 7)))
      : null;

  const uniqueUsers = currentWeek.analytics.unique_users ?? 0;
  const subscribers = currentWeek.analytics.subscribers ?? 0;
  const totalClicks = currentWeek.analytics.total_clicks ?? 0;
  const listenClicks = currentWeek.analytics.listen_clicks ?? 0;

  return {
    rangeLabel: 'Last 7 days',
    heroLabel: 'Profile views',
    heroValue: currentViews,
    profileViewsByDay,
    heroDeltaLabel,
    statTiles: [
      {
        label: 'Unique fans',
        value: uniqueUsers,
      },
      {
        label: 'Subscribed fans',
        value: subscribers,
        hint: buildCaptureRateHint(subscribers, uniqueUsers),
      },
      {
        label: 'Link clicks',
        value: totalClicks,
      },
      {
        label: 'Listen clicks',
        value: listenClicks,
      },
    ],
    chatPrompt: 'Ask Jovie about my audience trends and who is engaging most.',
  };
}
