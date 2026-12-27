'use client';
import { useState } from 'react';
import {
  defineEntityRail,
  EntityRail,
  type EntityRailProperty,
  type EntityRailTab,
} from '@/components/molecules/drawer';
import { hasAudienceActivity } from '@/lib/analytics/audience-activity';
import { readMeasuredDashboardCount } from '@/lib/analytics/evidence-receipt';
import { audienceFunnelView } from '@/lib/analytics/funnel-view';
import { getTimeRangeLabel } from '@/lib/analytics/time-range';
import { useDashboardAnalyticsQuery } from '@/lib/queries';
import { detectPlatform } from '@/lib/utils/platform-detection';
import type {
  AnalyticsRange,
  DashboardAnalyticsResponse,
} from '@/types/analytics';
import { buildAnalyticsActions } from './analytics-actions';
export type AnalyticsTab = 'cities' | 'countries' | 'sources' | 'links';
export interface AnalyticsSidebarProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export interface AnalyticsSidebarViewProps extends AnalyticsSidebarProps {
  readonly data: DashboardAnalyticsResponse | null | undefined;
  readonly loading: boolean;
  readonly isFetching?: boolean;
  readonly range: AnalyticsRange;
  /** Omit to hide the range control (static demo rails have one window). */
  readonly onRangeChange?: (range: AnalyticsRange) => void;
  /** Set only when the fetch failed; with no data the rail shows the error state. */
  readonly onRetry?: () => void;
  readonly activeTab?: AnalyticsTab;

  readonly testId?: string;
  readonly tabbedCardTestId?: string;
}

function trafficLabel(value: string, fallback: string) {
  if (!value.trim()) return fallback;
  if (!/^(?:https?:\/\/|[a-z0-9-]+\.[a-z])/iu.test(value)) return value;
  const platform = detectPlatform(value).platform;
  if (platform.id !== 'website') return platform.name;
  try {
    const path = new URL(
      value.includes('://') ? value : 'https://' + value
    ).pathname
      .split('/')
      .filter(Boolean)
      .at(-1);
    return path ? decodeURIComponent(path).replaceAll(/[-_]/g, ' ') : fallback;
  } catch {
    return fallback;
  }
}
function ranked(
  id: AnalyticsTab,
  label: string,
  items: EntityRailProperty[]
): EntityRailTab {
  return {
    id,
    label,
    sections: items
      .filter(item => item.label.trim() && item.value != null)
      .slice(0, 5)
      .map(item => ({ kind: 'properties', items: [item] })),
  };
}
export const analyticsRail = defineEntityRail<
  Pick<AnalyticsSidebarViewProps, 'data' | 'range' | 'onRangeChange'>
>()(({ data, range, onRangeChange }) => {
  const { stages } = audienceFunnelView(data, range);
  const empty =
    !!data &&
    stages.every(s => s.status === 'measured') &&
    !hasAudienceActivity(data);
  const [views, visitors, subscribers] = stages.map(stage => ({
    label: stage.label,
    value: stage.count,
  }));
  const links = ranked(
    'links',
    'Links',
    (data?.top_links ?? []).map((r, index) => ({
      label: trafficLabel(r.url, 'Link ' + (index + 1)),
      value: r.clicks,
    }))
  );
  return {
    identity: {
      title: 'Analytics',
      who: getTimeRangeLabel(range),
      facts: stages[2]?.rate ? stages[2].rate + ' capture rate' : undefined,
    },
    keyValues: [views, visitors, subscribers],
    actions: buildAnalyticsActions(empty, onRangeChange),
    nextStep: empty ? 'share' : undefined,
    tabs: [
      ranked(
        'cities',
        'Cities',
        (data?.top_cities ?? []).map(r => ({ label: r.city, value: r.count }))
      ),
      ranked(
        'countries',
        'Countries',
        (data?.top_countries ?? []).map(r => ({
          label: r.country,
          value: r.count,
        }))
      ),
      ranked(
        'sources',
        'Sources',
        (data?.top_referrers ?? []).map(r => ({
          label: r.referrer?.trim()
            ? trafficLabel(r.referrer, 'Other website')
            : 'Direct',
          value: r.count,
        }))
      ),
      {
        ...links,
        sections: [
          {
            kind: 'properties',
            items: [
              {
                label: 'Link Clicks',
                value: readMeasuredDashboardCount(data, 'total_clicks'),
              },
              { label: 'Listen Clicks', value: data?.listen_clicks },
              { label: 'Tip Link Visits', value: data?.tip_link_visits },
            ],
          },
          ...links.sections,
        ],
      },
    ],
  };
});
export function AnalyticsSidebarView(props: AnalyticsSidebarViewProps) {
  const {
    isOpen,
    onClose,
    data,
    loading,
    onRetry,
    testId = 'analytics-sidebar',
    activeTab,
  } = props;
  return (
    <EntityRail
      entityType='artist-profile'
      isOpen={isOpen}
      onClose={onClose}
      data={analyticsRail(props)}
      requestedTab={activeTab}
      state={
        loading ? 'loading' : onRetry && !data ? { retry: onRetry } : undefined
      }
      data-testid={testId}
    />
  );
}

export function AnalyticsSidebar({ isOpen, onClose }: AnalyticsSidebarProps) {
  const [range, setRange] = useState<AnalyticsRange>('30d');

  const { data, isPending, isFetching, isError, refetch } =
    useDashboardAnalyticsQuery({
      range,
      view: 'full',
      enabled: true,
    });

  return (
    <AnalyticsSidebarView
      isOpen={isOpen}
      onClose={onClose}
      data={data}
      // isPending, not isLoading: a fetch paused offline has no data and must
      // show the skeleton, not zeros. Disabled queries never reach this rail.
      loading={isPending}
      isFetching={isFetching}
      onRetry={isError ? refetch : undefined}
      range={range}
      onRangeChange={setRange}
    />
  );
}

export function StaticAnalyticsSidebar({
  isOpen,
  onClose,
  data,
  testId = 'demo-analytics-sidebar',
  tabbedCardTestId = 'demo-analytics-tabbed-card',
}: AnalyticsSidebarProps & {
  readonly data: DashboardAnalyticsResponse;
  readonly testId?: string;
  readonly tabbedCardTestId?: string;
}) {
  return (
    <AnalyticsSidebarView
      isOpen={isOpen}
      onClose={onClose}
      data={data}
      loading={false}
      range='30d'
      testId={testId}
      tabbedCardTestId={tabbedCardTestId}
    />
  );
}
