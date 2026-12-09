'use client';

import {
  PlainButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@jovie/ui';
import { Globe, HelpCircle, Link2, MapPin, Monitor } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ComponentType, SVGProps } from 'react';
import { ContentMetricCard } from '@/components/molecules/ContentMetricCard';
import { ContentMetricCardSkeleton } from '@/components/molecules/ContentMetricCardSkeleton';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { TimeRangeSelector } from '@/components/molecules/TimeRangeSelector';
import { DashboardRefreshButton } from '@/features/dashboard/molecules/DashboardRefreshButton';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import {
  type DashboardMetricKey,
  getContradictoryMetrics,
  isMetricEmpty,
  METRIC_DEFINITIONS,
  METRIC_EMPTY_LABELS,
} from '@/lib/analytics/metric-definitions';
import { usePlanGate } from '@/lib/queries';
import { captureException } from '@/lib/sentry/client-lite';
import { cn } from '@/lib/utils';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import { ANALYTICS_PAGE_RANGES } from './types';
import { useDashboardAnalyticsState } from './useDashboardAnalytics';

const numberFormatter = new Intl.NumberFormat();
const LOADING_SKELETON_COUNT = 5;
const LOADING_SKELETON_KEYS = Array.from(
  { length: LOADING_SKELETON_COUNT },
  (_, i) => `loading-${i}`
);

function observedMetric(
  data: DashboardAnalyticsResponse | undefined,
  key: DashboardMetricKey
): number | undefined {
  const receipt = data?.evidence?.metrics.find(metric => metric.metric === key);
  if (receipt) {
    if (
      (receipt.availability !== 'measured' &&
        receipt.availability !== 'measured_zero') ||
      (key === 'capture_rate' &&
        !(typeof receipt.denominator === 'number' && receipt.denominator > 0))
    ) {
      return undefined;
    }
    return Number.isFinite(receipt.value) && receipt.value >= 0
      ? receipt.value
      : undefined;
  }
  const value = data?.[key];
  return key !== 'capture_rate' &&
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0
    ? value
    : undefined;
}

function formatLinkType(linkType: string): string {
  const typeMap: Record<string, string> = {
    listen: 'Listen Link',
    social: 'Social Link',
    other: 'Other Link',
  };
  return typeMap[linkType] || linkType;
}

function DashboardAnalyticsMetricCard({
  label,
  value,
  meta,
  definition,
  loading,
  suspect,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly value: string;
  readonly meta?: string;
  /** One-line definition shown in tooltip. */
  readonly definition?: string;
  readonly loading?: boolean;
  /** When true, value is contradictory — show a safe placeholder instead. */
  readonly suspect?: boolean;
  readonly 'data-testid'?: string;
}) {
  if (loading) {
    return <ContentMetricCardSkeleton showIcon={false} showSubtitle={false} />;
  }

  const definitionTooltip = definition ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <PlainButton
          className='flex text-tertiary-token transition-colors hover:text-secondary-token focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
          aria-label={`About ${label}`}
        >
          <HelpCircle className='h-3 w-3' />
        </PlainButton>
      </TooltipTrigger>
      <TooltipContent side='top' className='max-w-50'>
        <p className='text-app'>{definition}</p>
      </TooltipContent>
    </Tooltip>
  ) : null;

  return (
    <ContentMetricCard
      label={
        <span className='block text-app text-secondary-token'>{label}</span>
      }
      value={
        suspect ? (
          <span
            title='Value may be inaccurate'
            data-testid={testId ? `${testId}-suspect` : undefined}
          >
            —
          </span>
        ) : (
          value
        )
      }
      subtitle={!suspect && meta ? meta : undefined}
      headerRight={definitionTooltip}
      data-testid={testId}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  List section — ranked list inside a card                          */
/* ------------------------------------------------------------------ */

interface ListItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

function ListSection({
  title,
  icon: Icon,
  loading,
  items,
  emptyMessage,
  available,
}: {
  readonly title: string;
  readonly icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly loading: boolean;
  readonly items: readonly ListItem[];
  readonly emptyMessage: string;
  readonly available: boolean;
}) {
  return (
    <ContentSurfaceCard>
      <div className='min-h-52 p-4 lg:p-5'>
        <div className='mb-3 flex items-center gap-2'>
          <Icon className='h-4 w-4 text-tertiary-token' />
          <h2 className='text-balance text-app font-caption text-secondary-token'>
            {title}
          </h2>
        </div>

        {loading && (
          <ul className='space-y-3' aria-hidden='true'>
            {LOADING_SKELETON_KEYS.map(key => (
              <li key={key} className='flex items-center justify-between'>
                <LoadingSkeleton height='h-4' width='w-28' rounded='sm' />
                <LoadingSkeleton height='h-4' width='w-10' rounded='sm' />
              </li>
            ))}
          </ul>
        )}
        {!loading && items.length > 0 && (
          <ul className='space-y-3'>
            {items.map((item, index) => (
              <li
                key={item.key}
                className='flex items-center justify-between group'
              >
                <div className='flex items-center gap-2 min-w-0 flex-1'>
                  <span className='w-4 text-2xs font-caption text-tertiary-token tabular-nums'>
                    {index + 1}
                  </span>
                  <span className='truncate text-app text-secondary-token transition-colors group-hover:text-primary-token'>
                    {item.label}
                  </span>
                </div>
                <span className='ml-2 text-app font-caption text-primary-token tabular-nums'>
                  {item.value}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!loading && items.length === 0 && (
          <p className='py-4 text-center text-app text-tertiary-token'>
            {available ? emptyMessage : 'Not measured'}
          </p>
        )}
      </div>
    </ContentSurfaceCard>
  );
}

/* ------------------------------------------------------------------ */
/*  Main analytics dashboard                                          */
/* ------------------------------------------------------------------ */

export function DashboardAnalytics() {
  const router = useRouter();
  const {
    artist,
    range,
    setRange,
    rangeTabsBaseId,
    rangePanelId,
    activeRangeTabId,
    data: response,
    error,
    loading,
    refresh,
    rangeLabel,
  } = useDashboardAnalyticsState();

  const { analyticsRetentionDays } = usePlanGate();

  if (!artist) {
    return (
      <PageErrorState message='Unable to load analytics. Your profile data is unavailable — please refresh the page.' />
    );
  }

  const data = !error && !loading ? response : undefined;
  const fmt = numberFormatter;
  const metrics = {
    profile_views: observedMetric(data, 'profile_views'),
    unique_users: observedMetric(data, 'unique_users'),
    subscribers: observedMetric(data, 'subscribers'),
    listen_clicks: observedMetric(data, 'listen_clicks'),
    total_clicks: observedMetric(data, 'total_clicks'),
    identified_users: observedMetric(data, 'identified_users'),
    capture_rate: observedMetric(data, 'capture_rate'),
    tip_link_visits: observedMetric(data, 'tip_link_visits'),
  };
  const showTipLinkVisits = (metrics.tip_link_visits ?? 0) > 0;
  const { profile_views: views, unique_users: visitors } = metrics;
  const contradictory = getContradictoryMetrics({
    ...metrics,
    unique_users: views === undefined ? undefined : visitors,
    subscribers: visitors === undefined ? undefined : metrics.subscribers,
    identified_users:
      visitors === undefined ? undefined : metrics.identified_users,
    listen_clicks:
      metrics.total_clicks === undefined ? undefined : metrics.listen_clicks,
  });
  const outcome = error
    ? 'failed'
    : loading
      ? 'loading'
      : views !== undefined &&
          views > 0 &&
          visitors !== undefined &&
          metrics.subscribers !== undefined &&
          !contradictory.has('unique_users') &&
          !contradictory.has('subscribers')
        ? 'populated'
        : views === 0 && visitors === 0 && metrics.subscribers === 0
          ? 'empty'
          : 'unavailable';

  function displayValue(key: DashboardMetricKey): string {
    const value = metrics[key];
    if (error) return '—';
    if (value === undefined) return 'Not measured';
    if (key === 'capture_rate') return `${fmt.format(value)}%`;
    if (isMetricEmpty(key, metrics)) return METRIC_EMPTY_LABELS[key];
    return fmt.format(value);
  }

  return (
    <div className='max-w-5xl space-y-8'>
      <h1 className='sr-only'>Analytics</h1>

      {/* Header */}
      <div className='flex items-center justify-between'>
        <p className='text-app text-secondary-token'>{rangeLabel}</p>
        <div className='flex items-center gap-2'>
          <DashboardRefreshButton
            ariaLabel='Refresh analytics'
            onRefresh={() => router.refresh()}
            onRefreshed={() => {
              refresh().catch(refreshError => {
                captureException(refreshError);
              });
            }}
          />
          <TimeRangeSelector
            variant='tabs'
            value={range}
            onValueChange={setRange}
            ranges={ANALYTICS_PAGE_RANGES}
            tabsBaseId={rangeTabsBaseId}
            panelId={rangePanelId}
            maxRetentionDays={analyticsRetentionDays ?? undefined}
          />
        </div>
      </div>

      <div
        id={rangePanelId}
        role='tabpanel'
        aria-labelledby={activeRangeTabId}
        data-analytics-outcome={outcome}
        className='space-y-6'
      >
        {/* Primary metrics — conversion funnel */}
        <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
          <DashboardAnalyticsMetricCard
            label={METRIC_DEFINITIONS.profile_views.label}
            definition={METRIC_DEFINITIONS.profile_views.definition}
            value={displayValue('profile_views')}
            loading={loading}
            data-testid='stat-profile-views'
          />
          <DashboardAnalyticsMetricCard
            label={METRIC_DEFINITIONS.unique_users.label}
            definition={METRIC_DEFINITIONS.unique_users.definition}
            value={displayValue('unique_users')}
            meta={
              views !== undefined &&
              views > 0 &&
              visitors !== undefined &&
              !contradictory.has('unique_users')
                ? `${Math.round((visitors / views) * 100)}% of views`
                : undefined
            }
            loading={loading}
            suspect={contradictory.has('unique_users')}
            data-testid='stat-unique-users'
          />
          <DashboardAnalyticsMetricCard
            label={METRIC_DEFINITIONS.subscribers.label}
            definition={METRIC_DEFINITIONS.subscribers.definition}
            value={displayValue('subscribers')}
            loading={loading}
            suspect={contradictory.has('subscribers')}
            data-testid='stat-subscribers'
          />
        </div>

        {/* Secondary metrics */}
        {!loading &&
          typeof data?.listen_clicks === 'number' &&
          typeof data?.identified_users === 'number' && (
            <div
              className={cn(
                'grid grid-cols-2 gap-3',
                showTipLinkVisits ? 'sm:grid-cols-5' : 'sm:grid-cols-4'
              )}
            >
              <DashboardAnalyticsMetricCard
                label={METRIC_DEFINITIONS.capture_rate.label}
                definition={METRIC_DEFINITIONS.capture_rate.definition}
                value={displayValue('capture_rate')}
                suspect={contradictory.has('capture_rate')}
                data-testid='stat-capture-rate'
              />
              <DashboardAnalyticsMetricCard
                label={METRIC_DEFINITIONS.listen_clicks.label}
                definition={METRIC_DEFINITIONS.listen_clicks.definition}
                value={displayValue('listen_clicks')}
                suspect={contradictory.has('listen_clicks')}
                data-testid='stat-listen-clicks'
              />
              <DashboardAnalyticsMetricCard
                label={METRIC_DEFINITIONS.identified_users.label}
                definition={METRIC_DEFINITIONS.identified_users.definition}
                value={displayValue('identified_users')}
                suspect={contradictory.has('identified_users')}
                data-testid='stat-identified-users'
              />
              <DashboardAnalyticsMetricCard
                label={METRIC_DEFINITIONS.total_clicks.label}
                definition={METRIC_DEFINITIONS.total_clicks.definition}
                value={displayValue('total_clicks')}
                data-testid='stat-total-clicks'
              />
              {showTipLinkVisits ? (
                <DashboardAnalyticsMetricCard
                  label={METRIC_DEFINITIONS.tip_link_visits.label}
                  definition={METRIC_DEFINITIONS.tip_link_visits.definition}
                  value={displayValue('tip_link_visits')}
                  data-testid='stat-tip-link-visits'
                />
              ) : null}
            </div>
          )}

        {error && (
          <ContentSurfaceCard>
            <p
              role='alert'
              className='px-4 py-3 text-center text-app text-destructive'
            >
              {error}
            </p>
          </ContentSurfaceCard>
        )}

        {/* Lists */}
        {!error && (
          <div className='grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4'>
            <ListSection
              title='Top Cities'
              icon={MapPin}
              loading={loading}
              items={(data?.top_cities ?? []).map(c => ({
                key: c.city,
                label: c.city,
                value: fmt.format(c.count),
              }))}
              emptyMessage='No city data yet'
              available={Array.isArray(data?.top_cities)}
            />
            <ListSection
              title='Traffic Sources'
              icon={Globe}
              loading={loading}
              items={(data?.top_referrers ?? []).map(r => ({
                key: r.referrer || 'direct',
                label: r.referrer || 'Direct',
                value: fmt.format(r.count),
              }))}
              emptyMessage='No referrer data yet'
              available={Array.isArray(data?.top_referrers)}
            />
            <ListSection
              title='Top Links'
              icon={Link2}
              loading={loading}
              items={(data?.top_links ?? []).map(link => ({
                key: link.id,
                label: formatLinkType(link.url),
                value: fmt.format(link.clicks),
              }))}
              emptyMessage='No link data yet'
              available={Array.isArray(data?.top_links)}
            />
            <ListSection
              title='Clicks by operating system'
              icon={Monitor}
              loading={loading}
              items={(data?.top_operating_systems ?? []).map(row => ({
                key: row.os,
                label: row.os,
                value: fmt.format(row.count),
              }))}
              emptyMessage='No operating system data yet'
              available={Array.isArray(data?.top_operating_systems)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
