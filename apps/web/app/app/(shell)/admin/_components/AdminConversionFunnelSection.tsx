import { ArrowDown, Filter } from 'lucide-react';
import { ContentMetricCard } from '@/components/molecules/ContentMetricCard';
import { ContentMetricCardSkeleton } from '@/components/molecules/ContentMetricCardSkeleton';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSectionHeaderSkeleton } from '@/components/molecules/ContentSectionHeaderSkeleton';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { formatPercent } from '@/lib/admin/format';
import { getFounderFunnelData } from '@/lib/admin/founder-funnel';
import type { FounderFunnelData } from '@/lib/admin/types';

const FUNNEL_SKELETON_KEYS = [
  'onboarding_chats',
  'accounts_created',
  'profile_claimed',
  'onboarding_complete',
  'paid',
] as const;

export async function AdminConversionFunnelSection({
  initialFunnel,
}: Readonly<{ initialFunnel?: FounderFunnelData }> = {}) {
  const funnel = initialFunnel ?? (await getFounderFunnelData('all'));

  return (
    <ContentSurfaceCard
      className='overflow-hidden'
      data-testid='admin-conversion-funnel'
    >
      <ContentSectionHeader
        title='User conversion funnel'
        subtitle='All-time founder funnel'
        className='min-h-0 px-(--app-shell-header-padding-x) py-3'
      />

      {funnel.errors.length > 0 ? (
        <div className='px-(--app-shell-content-padding-x) pb-(--app-shell-content-padding-y)'>
          <p className='text-xs text-(--color-danger)'>
            {funnel.errors.join('; ')}
          </p>
        </div>
      ) : null}

      <div className='grid gap-3 px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y) sm:grid-cols-5'>
        {funnel.stages.map((stage, i) => (
          <ContentMetricCard
            key={stage.key}
            icon={i === 0 ? Filter : ArrowDown}
            iconClassName={'text-tertiary-token'}
            label={stage.label}
            value={stage.count.toLocaleString()}
            subtitle={
              stage.conversionRate === null
                ? 'Top of funnel'
                : `${formatPercent(stage.conversionRate)} from prev`
            }
          />
        ))}
      </div>
    </ContentSurfaceCard>
  );
}

export function AdminConversionFunnelSectionSkeleton() {
  return (
    <ContentSurfaceCard className='overflow-hidden'>
      <ContentSectionHeaderSkeleton
        titleWidth='w-40'
        descriptionWidth='w-64'
        className='min-h-0 px-(--app-shell-header-padding-x) py-3'
      />
      <div className='grid gap-3 px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y) sm:grid-cols-5'>
        {FUNNEL_SKELETON_KEYS.map(metricKey => (
          <ContentMetricCardSkeleton key={metricKey} />
        ))}
      </div>
    </ContentSurfaceCard>
  );
}
