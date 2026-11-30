'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { AppSegmentControl } from '@/components/atoms/AppSegmentControl';
import { HudObservationStatus } from '@/components/features/admin/hud/HudObservationStatus';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { APP_ROUTES } from '@/constants/routes';
import type {
  FounderFunnelData,
  FounderFunnelStage,
  FounderFunnelTimeRange,
} from '@/lib/admin/types';
import {
  type HudObservationState,
  isSuccessfulHudObservation,
} from '@/lib/hud/observation';
import { FREQUENT_CACHE } from '@/lib/queries/cache-strategies';
import { cn } from '@/lib/utils';

const RANGE_OPTIONS: ReadonlyArray<{
  value: FounderFunnelTimeRange;
  label: string;
}> = [
  { value: '7d', label: '7d' }, // ui-casing-allow: compact range pill
  { value: '30d', label: '30d' }, // ui-casing-allow: compact range pill
  { value: 'all', label: 'All Time' },
];

const FUNNEL_BODY_CLASS = 'min-h-20';

function formatPercent(rate: number | null): string {
  if (rate === null) return '\u2014';
  // Never round a non-zero conversion down to "0.0%".
  if (rate > 0 && rate < 0.0005) return '<0.1%';
  return `${(rate * 100).toFixed(1)}%`;
}

const RANGE_WINDOW_LABEL: Record<FounderFunnelTimeRange, string> = {
  '7d': 'Cohort entered in last 7d', // ui-casing-allow: compact window label
  '30d': 'Cohort entered in last 30d', // ui-casing-allow: compact window label
  all: 'All time',
};

/**
 * Window and population behind every funnel count, so Growth numbers are
 * never compared against differently-scoped counts (People, Lifecycle).
 */
export function founderFunnelScopeLabel(range: FounderFunnelTimeRange): string {
  return `${RANGE_WINDOW_LABEL[range]} · accounts excl. internal/test · chats anonymous`;
}

/** Footer copy for a stage tile; only the first stage is top of funnel. */
export function founderFunnelStageFooter(
  stage: FounderFunnelStage,
  index: number,
  isBiggestLeak: boolean
): string {
  if (index === 0) return 'Top of funnel';
  if (index === 1) return 'Account cohort starts here';
  if (stage.dropOff === null) return 'No entrants from previous step';
  if (stage.dropOff < 0) return 'Stage counts are not nested';
  if (isBiggestLeak) {
    return `Largest count gap · −${stage.dropOff.toLocaleString('en-US')}`;
  }
  return `−${stage.dropOff.toLocaleString('en-US')} fewer accounts`;
}

async function fetchFounderFunnel(
  range: FounderFunnelTimeRange,
  signal: AbortSignal
): Promise<FounderFunnelData> {
  const response = await fetch(`/api/admin/hud/founder-funnel?range=${range}`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Request failed (${response.status})`);
  }
  return (await response.json()) as FounderFunnelData;
}

function RangeSelector({
  value,
  onChange,
}: Readonly<{
  readonly value: FounderFunnelTimeRange;
  readonly onChange: (range: FounderFunnelTimeRange) => void;
}>) {
  return (
    <AppSegmentControl
      size='sm'
      surface='ghost'
      value={value}
      onValueChange={onChange}
      options={RANGE_OPTIONS}
      semantics='radio'
      aria-label='Funnel Time Range'
    />
  );
}

function StageConnector({
  stage,
  isBiggestLeak,
}: Readonly<{
  readonly stage: FounderFunnelStage;
  readonly isBiggestLeak: boolean;
}>) {
  return (
    <div
      className='flex shrink-0 flex-col items-center justify-center px-0.5'
      aria-hidden='true'
    >
      <span
        className={cn(
          'text-xs font-medium tabular-nums',
          isBiggestLeak ? 'text-error' : 'text-tertiary-token'
        )}
      >
        {stage.conversionRate === null
          ? '\u2014'
          : formatPercent(stage.conversionRate)}
      </span>
      <span
        className={cn(
          'text-sm leading-none',
          isBiggestLeak ? 'text-error' : 'text-tertiary-token'
        )}
      >
        →
      </span>
    </div>
  );
}

function FunnelStageTile({
  stage,
  index,
  isBiggestLeak,
}: Readonly<{
  readonly stage: FounderFunnelStage;
  readonly index: number;
  readonly isBiggestLeak: boolean;
}>) {
  const footer = founderFunnelStageFooter(stage, index, isBiggestLeak);
  // The accessible name starts with the visible text, in visible order
  // (WCAG 2.5.3 label in name), then adds the drill-down hint.
  const visibleText = [
    stage.label,
    stage.count.toLocaleString('en-US'),
    footer,
    stage.identifiable ? null : 'Anonymous · aggregate only',
  ]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      <p className='text-2xs font-semibold text-tertiary-token'>
        {stage.label}
      </p>
      <p className='mt-0.5 text-2xl font-semibold leading-none tracking-tight text-primary-token tabular-nums'>
        {stage.count.toLocaleString('en-US')}
      </p>
      <p
        className={cn(
          'mt-1 text-xs',
          isBiggestLeak ? 'font-medium text-error' : 'text-tertiary-token'
        )}
      >
        {footer}
      </p>
      {!stage.identifiable ? (
        <p className='mt-0.5 text-2xs text-tertiary-token'>
          Anonymous · aggregate only
        </p>
      ) : null}
    </>
  );

  const tileClass = cn(
    'min-w-32 shrink-0 rounded-(--radius-md) border p-2.5',
    isBiggestLeak ? 'border-error' : 'border-transparent'
  );

  if (stage.drillDownHref === null) {
    return (
      <div
        className={tileClass}
        data-testid={`founder-funnel-stage-${stage.key}`}
        title={`${stage.description} — anonymous aggregate, no per-person records`}
      >
        {content}
      </div>
    );
  }

  return (
    <Link
      href={stage.drillDownHref}
      className={tileClass}
      data-testid={`founder-funnel-stage-${stage.key}`}
      title={stage.description}
      aria-label={`${visibleText}; inspect underlying entities`}
    >
      {content}
    </Link>
  );
}

function FunnelFlow({
  funnel,
  urlSearchParams,
}: Readonly<{
  readonly funnel: FounderFunnelData;
  readonly urlSearchParams?: string;
}>) {
  const biggestAccountGap = funnel.stages
    .slice(2)
    .reduce<FounderFunnelStage | null>(
      (largest, stage) =>
        (stage.dropOff ?? 0) > (largest?.dropOff ?? 0) ? stage : largest,
      null
    );
  return (
    <ul className='flex items-stretch gap-1 overflow-x-auto'>
      {funnel.stages.map((stage, i) => {
        const isBiggestLeak = i > 1 && stage.key === biggestAccountGap?.key;
        const comparableStage = i > 1 && (stage.dropOff ?? -1) >= 0;
        const connectorStage = comparableStage
          ? stage
          : { ...stage, conversionRate: null };
        const params = new URLSearchParams(urlSearchParams);
        params.set('funnelStage', stage.key);
        // A pending navigation still displays the previous server cohort.
        params.set('funnelRange', funnel.timeRange);
        const displayedStage =
          urlSearchParams !== undefined && stage.drillDownHref
            ? {
                ...stage,
                drillDownHref: `${APP_ROUTES.ADMIN_GROWTH}?${params.toString()}`,
              }
            : stage;
        return (
          <li key={stage.key} className='flex list-none items-center'>
            {i > 0 ? (
              <StageConnector
                stage={connectorStage}
                isBiggestLeak={isBiggestLeak}
              />
            ) : null}
            <FunnelStageTile
              stage={displayedStage}
              index={i}
              isBiggestLeak={isBiggestLeak}
            />
          </li>
        );
      })}
    </ul>
  );
}

function FunnelFlowSkeleton() {
  return (
    <div className='flex gap-3' data-testid='hud-bottleneck-skeleton'>
      {['chats', 'accounts', 'claimed', 'onboarded', 'paid'].map(key => (
        <div key={key} className='min-w-32 p-2.5'>
          <div className='h-3 w-20 animate-pulse rounded bg-surface-1' />
          <div className='mt-1 h-6 w-14 animate-pulse rounded bg-surface-1' />
          <div className='mt-1 h-3 w-16 animate-pulse rounded bg-surface-1' />
        </div>
      ))}
    </div>
  );
}

function isEmptyFunnel(funnel: FounderFunnelData | undefined): boolean {
  return Boolean(funnel?.stages.every(stage => stage.count === 0));
}

function hasFunnelQueryErrors(funnel: FounderFunnelData | undefined): boolean {
  return Boolean(funnel && funnel.errors.length > 0);
}

function resolveFunnelObservation(query: {
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly data: FounderFunnelData | undefined;
}): HudObservationState {
  if (query.isError || hasFunnelQueryErrors(query.data)) return 'unavailable';
  if (query.isLoading && !query.data) return 'loading';
  if (!query.data) return 'empty';
  if (isEmptyFunnel(query.data)) return 'empty';
  return 'fresh';
}

function observationMessage(
  state: HudObservationState,
  funnel: FounderFunnelData | undefined
): string {
  if (state === 'unavailable') {
    return funnel && !hasFunnelQueryErrors(funnel) && !isEmptyFunnel(funnel)
      ? 'Showing last known funnel. Retry to refresh.'
      : 'Funnel data is unavailable.';
  }
  if (state === 'empty') {
    return 'No funnel data yet. Zero is shown only after a successful observation.';
  }
  if (state === 'loading') {
    return 'Loading funnel.';
  }
  return 'Customer funnel observed.';
}

/**
 * Scan-first customer/creator bottleneck. Funnel only — MRR and velocity
 * live once in the survival and noise bands.
 */
export function FounderFunnelBand({
  initialFunnel = null,
  growth,
}: {
  readonly initialFunnel?: FounderFunnelData | null;
  readonly growth?: {
    readonly pending: boolean;
    readonly urlSearchParams: string;
    readonly onChange: (range: FounderFunnelTimeRange) => void;
    readonly onRetry: () => void;
  };
}) {
  const [localRange, setLocalRange] = useState<FounderFunnelTimeRange>(
    initialFunnel?.timeRange ?? '30d'
  );

  const range = growth && initialFunnel ? initialFunnel.timeRange : localRange;
  const funnelQuery = useQuery({
    enabled: !growth,
    queryKey: ['hud', 'founder-funnel', range],
    queryFn: ({ signal }) => fetchFounderFunnel(range, signal),
    ...FREQUENT_CACHE,
    initialData:
      initialFunnel && range === initialFunnel.timeRange
        ? initialFunnel
        : undefined,
  });

  // Growth aggregate and rows arrive together; HUD stays locally queryable.
  const funnel = growth ? (initialFunnel ?? undefined) : funnelQuery.data;
  const observation = resolveFunnelObservation(
    growth ? { data: funnel, isLoading: false, isError: false } : funnelQuery
  );
  const showFunnel =
    Boolean(funnel) &&
    !isEmptyFunnel(funnel) &&
    (isSuccessfulHudObservation(observation) || observation === 'unavailable');
  const handleRetry =
    growth?.onRetry ??
    (() => {
      funnelQuery.refetch().catch(() => {});
    });

  return (
    <ContentSurfaceCard className='overflow-hidden' aria-busy={growth?.pending}>
      <ContentSectionHeader
        title='Customer Funnel'
        subtitle={
          growth?.pending
            ? 'Updating funnel range…'
            : 'Stage counts for the selected window.'
        }
        density='compact'
        className='min-h-0 px-(--app-shell-header-padding-x) py-3'
        actions={
          <RangeSelector
            value={range}
            onChange={growth?.onChange ?? setLocalRange}
          />
        }
      />
      <div
        className={cn(
          'px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y)',
          FUNNEL_BODY_CLASS
        )}
      >
        {funnel && funnel.errors.length > 0 ? (
          <p className='mb-2 text-xs text-error'>{funnel.errors.join('; ')}</p>
        ) : null}
        {observation === 'loading' && !funnel ? (
          <FunnelFlowSkeleton />
        ) : showFunnel && funnel ? (
          <>
            <p
              className='mb-2 text-2xs text-tertiary-token'
              data-testid='founder-funnel-scope'
            >
              {founderFunnelScopeLabel(funnel.timeRange)}
            </p>
            <FunnelFlow
              funnel={funnel}
              urlSearchParams={growth?.urlSearchParams}
            />
            {observation === 'unavailable' ? (
              <HudObservationStatus
                state='unavailable'
                message={observationMessage(observation, funnel)}
                onRetry={handleRetry}
                testId='hud-bottleneck-observation'
              />
            ) : null}
          </>
        ) : (
          <HudObservationStatus
            state={observation}
            message={observationMessage(observation, funnel)}
            onRetry={
              observation === 'unavailable' || observation === 'stale'
                ? handleRetry
                : undefined
            }
            testId='hud-bottleneck-observation'
          />
        )}
      </div>
    </ContentSurfaceCard>
  );
}
