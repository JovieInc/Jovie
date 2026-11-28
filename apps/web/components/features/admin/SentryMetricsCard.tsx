import { AlertOctagon, Bug, Flame, Users } from 'lucide-react';
import { ContentMetricCard } from '@/components/molecules/ContentMetricCard';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import type { AdminSentryMetrics } from '@/lib/admin/types';

interface SentryMetricsCardProps {
  readonly metrics: AdminSentryMetrics;
}

interface MetricBlockProps {
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly iconClassName: string;
  readonly label: string;
  readonly value: string;
}

function MetricBlock({
  icon: Icon,
  iconClassName,
  label,
  value,
}: Readonly<MetricBlockProps>) {
  return (
    <ContentMetricCard
      label={label}
      value={value}
      icon={Icon}
      iconClassName={iconClassName}
      bodyClassName='space-y-1'
      valueClassName='text-3xl font-[620] leading-none tracking-[-0.032em] text-primary-token tabular-nums'
    />
  );
}

function formatMetric(value: number): string {
  return value.toLocaleString('en-US');
}

export function SentryMetricsCard({
  metrics,
}: Readonly<SentryMetricsCardProps>) {
  if (!metrics.isConfigured || !metrics.isAvailable) {
    return (
      <ContentSurfaceCard className='overflow-hidden'>
        <ContentSectionHeader
          title='Sentry'
          className='px-(--app-shell-header-padding-x) py-3'
        />
        <div className='px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y)'>
          <p className='text-app text-secondary-token'>
            {metrics.isConfigured
              ? (metrics.errorMessage ??
                'Sentry metrics are temporarily unavailable. Please try again shortly.')
              : 'Sentry integration not configured. Add SENTRY_AUTH_TOKEN and SENTRY_ORG_SLUG to enable error tracking.'}
          </p>
        </div>
      </ContentSurfaceCard>
    );
  }

  const topIssueLabel =
    metrics.topIssueTitle && metrics.topIssueShortId
      ? `${metrics.topIssueShortId}: ${metrics.topIssueTitle}`
      : 'No unresolved issues in the last 24 hours.';

  return (
    <ContentSurfaceCard className='overflow-hidden'>
      <ContentSectionHeader
        title='Sentry'
        subtitle='Production errors from the last 24 hours'
        className='px-(--app-shell-header-padding-x) py-3'
      />
      <div className='space-y-4 px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y)'>
        <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
          <MetricBlock
            icon={Bug}
            iconClassName='text-tertiary-token'
            label='Unresolved Issues'
            value={formatMetric(metrics.unresolvedIssues24h)}
          />
          <MetricBlock
            icon={Flame}
            iconClassName='text-tertiary-token'
            label='Error Events'
            value={formatMetric(metrics.totalEvents24h)}
          />
          <MetricBlock
            icon={Users}
            iconClassName='text-tertiary-token'
            label='Impacted Users'
            value={formatMetric(metrics.impactedUsers24h)}
          />
          <MetricBlock
            icon={AlertOctagon}
            iconClassName='text-tertiary-token'
            label='Critical Issues'
            value={formatMetric(metrics.criticalIssues24h)}
          />
        </div>

        <ContentSurfaceCard>
          <div className='p-3.5'>
            <p className='text-2xs font-medium tracking-[0.04em] text-tertiary-token'>
              Top unresolved issue
            </p>
            <p
              className='mt-1 truncate text-xs leading-[18px] text-secondary-token'
              title={topIssueLabel}
            >
              {topIssueLabel}
            </p>
          </div>
        </ContentSurfaceCard>
      </div>
    </ContentSurfaceCard>
  );
}
