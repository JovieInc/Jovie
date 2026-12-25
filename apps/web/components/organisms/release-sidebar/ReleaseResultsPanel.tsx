'use client';

import { useQuery } from '@tanstack/react-query';
import { DrawerSection } from '@/components/molecules/drawer';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { PROVIDER_LABELS } from '@/lib/discography/provider-labels';
import { STREAMING_DSP_KEYS } from '@/lib/dsp-registry';
import { usePlanGate } from '@/lib/queries';
import { STANDARD_CACHE } from '@/lib/queries/cache-strategies';
import { fetchWithTimeout } from '@/lib/queries/fetch';
import { queryKeys } from '@/lib/queries/keys';
import type { ReleaseResults } from '@/types/analytics';
import type { Release } from './types';

interface ResultsProps {
  readonly release: Pick<Release, 'id' | 'providers' | 'releaseDate'>;
}

export function ReleaseResultsSummary({
  report,
  release,
}: ResultsProps & { readonly report: ReleaseResults }) {
  const byService = new Map(report.taps.map(row => [row.provider, row.taps]));
  for (const { key } of release.providers) {
    if (STREAMING_DSP_KEYS.includes(key) && !byService.has(key))
      byService.set(key, 0);
  }
  const period =
    report.throughDay === 0
      ? 'Launch day'
      : `Launch through day ${report.throughDay}`;
  return (
    <DrawerSection
      title='Release results'
      surface='plain'
      contentClassName='space-y-2 text-xs'
    >
      <p className='text-secondary-token'>
        {period}
        {report.complete ? '' : ' so far'} · {report.timeZone}
      </p>
      {report.taps.length ? (
        <dl className='space-y-1'>
          {[...byService]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([provider, taps]) => (
              <div
                key={provider}
                className='flex items-baseline justify-between gap-2'
              >
                <dt>{PROVIDER_LABELS[provider]}</dt>
                <dd className='shrink-0 font-medium tabular-nums'>
                  {taps.toLocaleString()} {taps === 1 ? 'tap' : 'taps'}
                </dd>
              </div>
            ))}
        </dl>
      ) : (
        <p>No music service taps recorded.</p>
      )}
      <p className='text-pretty text-secondary-token'>
        Visits and new fans aren’t counted per release yet.
      </p>
    </DrawerSection>
  );
}

function PaidResults({ release }: ResultsProps) {
  const { data, isError } = useQuery({
    queryKey: queryKeys.releases.results(release.id),
    queryFn: ({ signal }) =>
      fetchWithTimeout<ReleaseResults | null>(
        `/api/dashboard/releases/${encodeURIComponent(release.id)}/analytics?report=launch`,
        { signal, cache: 'no-store' }
      ),
    ...STANDARD_CACHE,
  });
  if (data === null) return null;
  if (isError || !data)
    return (
      <DrawerSection title='Release results' surface='plain'>
        <p className='text-xs text-secondary-token' role='status'>
          {isError ? 'Couldn’t load release results.' : 'Loading results…'}
        </p>
      </DrawerSection>
    );
  return <ReleaseResultsSummary release={release} report={data} />;
}

export function ReleaseResultsPanel({ release }: ResultsProps) {
  const { canAccessAdvancedAnalytics, isLoading, isError } = usePlanGate();
  if (isLoading || isError) return null;
  if (canAccessAdvancedAnalytics) return <PaidResults release={release} />;
  if (!release.releaseDate || Date.parse(release.releaseDate) > Date.now())
    return null;
  return (
    <DrawerSection
      title='Release results'
      surface='plain'
      contentClassName='space-y-2'
    >
      <p className='text-pretty text-xs text-secondary-token'>
        See taps by music service from launch through day 7.
      </p>
      <UpgradeButton size='sm'>{`Upgrade to ${PRO_PLAN_DISPLAY_NAME}`}</UpgradeButton>
    </DrawerSection>
  );
}
