'use client';

// @coverage-via apps/web/components/features/admin/hud/HudFactoryBand.test.tsx
import { ProgressBar, StatusGlyph } from '@jovie/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  formatPercent,
  formatUntil,
} from '@/components/features/admin/capacity/capacity-format';
import { ContentMetricRow } from '@/components/molecules/ContentMetricRow';
import { MeasuredValue } from '@/components/molecules/MeasuredValue';
import { APP_ROUTES } from '@/constants/routes';
import {
  type CaptainView,
  type FactoryCaptain,
  type FactoryPlan,
  type FactoryReadings,
  factoryPulse,
  LINEAR_READING_MAX_AGE_MS,
  readingAgeMs,
  viewCaptains,
} from '@/lib/hud/factory-band/contract';
import {
  ago,
  CAPTAIN_STATUS,
  oldestReading,
  PULSE,
  pulseDetail,
} from '@/lib/hud/factory-band/display';
import type {
  CountMeasurement,
  DeliveryMergedPullRequest,
} from '@/lib/ovie/shipping-state';
import type { ShippingStateView } from '@/lib/ovie/shipping-state-client';
import type { HudAccessMode, HudMetrics } from '@/types/hud';
import { useHudShippingStateQuery } from './useHudShippingStateQuery';
import { useNowMinute } from './useNowMinute';

const ROWS_SHOWN = 5;

function Part({
  title,
  readAt,
  stale = false,
  now,
  testId,
  children,
}: Readonly<{
  readonly title: string;
  readonly readAt: string | null;
  readonly stale?: boolean;
  readonly now: number;
  readonly testId: string;
  readonly children: ReactNode;
}>) {
  const read = ago(readAt, now);
  return (
    <section
      aria-label={title}
      className='min-w-0 space-y-2'
      data-testid={testId}
    >
      <div className='flex items-baseline justify-between gap-3'>
        <h3 className='text-balance text-app font-semibold text-primary-token'>
          {title}
        </h3>
        <p
          className={`text-2xs tabular-nums ${stale ? 'text-warning' : 'text-tertiary-token'}`}
        >
          {read ? `${stale ? 'Stale, read' : 'Read'} ${read}` : 'Not read yet'}
        </p>
      </div>
      {children}
    </section>
  );
}

function Row({
  label,
  value,
}: Readonly<{ readonly label: string; readonly value: ReactNode }>) {
  return (
    <ContentMetricRow
      label={label}
      value={value}
      className='bg-transparent px-0 py-1'
    />
  );
}

function Missing({ children }: Readonly<{ readonly children: ReactNode }>) {
  return <p className='text-app text-secondary-token'>{children}</p>;
}

function CaptainRow({
  captain,
  showDetail,
  now,
}: Readonly<{
  readonly captain: FactoryCaptain;
  readonly showDetail: boolean;
  readonly now: number;
}>) {
  const status = CAPTAIN_STATUS[captain.status];
  const turn = ago(captain.lastTurnAt, now);
  return (
    <li
      className='grid grid-cols-2 items-start gap-x-4 gap-y-1 py-2 md:grid-cols-6'
      data-testid='hud-factory-captain'
    >
      <p className='flex min-w-0 items-center gap-2 text-app font-semibold text-primary-token'>
        <StatusGlyph state={status.glyph} size='sm' aria-hidden='true' />
        <span className='truncate' title={captain.thread}>
          {captain.name}
        </span>
      </p>
      <p className='text-right text-app text-secondary-token md:text-left'>
        {status.label}
      </p>
      <div className='col-span-2 min-w-0 text-app md:col-span-2'>
        {showDetail && captain.item ? (
          <p className='truncate text-primary-token' title={captain.item}>
            {captain.item}
          </p>
        ) : null}
        {showDetail && captain.blocker ? (
          <p
            className='truncate text-secondary-token'
            title={captain.blocker}
          >{`Blocked: ${captain.blocker}`}</p>
        ) : null}
        {showDetail && !captain.item && !captain.blocker ? (
          <p className='text-tertiary-token'>No item reported</p>
        ) : null}
      </div>
      <p
        className='truncate text-app text-tertiary-token'
        title={captain.model ?? undefined}
      >
        {captain.model?.split('/').at(-1) ?? 'Model not reported'}
      </p>
      <p className='text-right text-app tabular-nums text-secondary-token'>
        {turn ?? 'No turn yet'}
      </p>
    </li>
  );
}

function Captains({
  view,
  showDetail,
  now,
}: Readonly<{
  readonly view: CaptainView;
  readonly showDetail: boolean;
  readonly now: number;
}>) {
  if (!view.fresh) {
    const last = ago(view.lastReadAt, now);
    return (
      <div role='status' data-testid='hud-factory-captains-missing'>
        <p className='flex items-center gap-2 text-sm font-semibold text-error-text'>
          <StatusGlyph state='error' size='sm' aria-hidden='true' />
          No fresh reading
        </p>
        <p className='mt-1 text-app tabular-nums text-secondary-token'>
          {view.reason}
        </p>
        <p className='text-app text-tertiary-token'>
          {last ? `Last good reading ${last}` : 'No good reading so far'}
        </p>
      </div>
    );
  }
  const troubleFirst = [...view.captains].sort(
    (a, b) => Number(b.status === 'failed') - Number(a.status === 'failed')
  );
  return (
    <ul>
      {troubleFirst.map(captain => (
        <CaptainRow
          key={captain.thread}
          captain={captain}
          showDetail={showDetail}
          now={now}
        />
      ))}
    </ul>
  );
}

const STALE_SOURCE_STATES = new Set(['stale', 'disconnected', 'degraded']);

function ShippingCount({
  view,
  sourceId,
  source,
  count,
  now,
}: Readonly<{
  readonly view: ShippingStateView;
  readonly sourceId: string;
  readonly source: string;
  readonly count: CountMeasurement;
  readonly now: number;
}>) {
  const evidence = view.sources?.[sourceId];
  const stale =
    view.connection !== 'connected' ||
    STALE_SOURCE_STATES.has(evidence?.state ?? '');
  return (
    <MeasuredValue
      state={count.value === null ? 'unknown' : stale ? 'stale' : 'measured'}
      value={count.value?.toLocaleString('en-US')}
      source={source}
      ageMs={readingAgeMs(evidence?.lastSuccessAt, now)}
    />
  );
}

function MergedToday({
  merges,
  showDetail,
  now,
}: Readonly<{
  readonly merges: readonly DeliveryMergedPullRequest[];
  readonly showDetail: boolean;
  readonly now: number;
}>) {
  return (
    <ul className='min-h-32 space-y-1.5' aria-label='Latest Merges'>
      {merges.slice(0, ROWS_SHOWN).map(merge => (
        <li
          key={`${merge.repo}#${merge.number}`}
          className='flex items-baseline justify-between gap-3 text-app'
          data-testid='hud-factory-merge'
        >
          <span className='min-w-0 truncate text-secondary-token'>
            <span className='tabular-nums text-primary-token'>
              {`${merge.repo.split('/').at(-1)}#${merge.number}`}
            </span>
            {showDetail ? ` ${merge.title}` : null}
          </span>
          <span className='shrink-0 tabular-nums text-tertiary-token'>
            {ago(merge.mergedAt, now)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlanRow({
  plan,
  now,
}: Readonly<{ readonly plan: FactoryPlan; readonly now: number }>) {
  const resets = formatUntil(plan.resetsAt, now);
  const reset =
    resets === 'passed'
      ? 'reset since this reading'
      : resets === 'Unknown'
        ? 'reset time unknown'
        : `resets ${resets}`;
  const left =
    plan.remainingPercent === null
      ? 'Left unknown'
      : `${formatPercent(plan.remainingPercent)} left`;
  return (
    <Row
      label={plan.label}
      value={
        <MeasuredValue
          state={plan.fresh ? 'measured' : 'stale'}
          value={`${left}, ${reset}`}
          source='Plan registry'
          ageMs={readingAgeMs(plan.observedAt, now)}
        />
      }
    />
  );
}

export interface HudFactoryBandViewProps {
  /** Undefined when Ops answered without the factory readings. */
  readonly readings: FactoryReadings | undefined;
  readonly shipping: ShippingStateView;
  /** The kiosk link shows states and counts, never titles or messages. */
  readonly accessMode: HudAccessMode;
  readonly now: number;
}

export function HudFactoryBandView({
  readings,
  shipping,
  accessMode,
  now,
}: Readonly<HudFactoryBandViewProps>) {
  const showDetail = accessMode === 'admin';
  const merges = shipping.delivery.merges.recent ?? [];
  const captains = viewCaptains(readings?.captains, now);
  const pulse = factoryPulse(
    captains,
    merges.map(merge => merge.mergedAt),
    now
  );
  const headline = PULSE[pulse.state];
  const githubWatchdogRuns =
    captains.fresh && captains.writer === 'github-workflow';
  const linearReadAt = readings?.linearReadAt ?? null;
  const linearAge = readingAgeMs(linearReadAt, now);
  const linearStale =
    linearAge === null || linearAge > LINEAR_READING_MAX_AGE_MS;
  const design = readings?.design ?? null;
  const waiting = readings?.waiting ?? null;
  const plans = readings?.plans;
  const mergeEvidence = shipping.sources?.['github-merges'];

  return (
    <section
      aria-label='Jovie Factory'
      className='space-y-8 py-2'
      data-testid='hud-factory-band'
      data-pulse={pulse.state}
    >
      <header>
        <h2 className='text-balance text-app font-medium text-secondary-token'>
          Jovie Factory
        </h2>
        <p
          className='mt-1 flex items-center gap-3 text-3xl font-semibold tracking-tight text-primary-token'
          data-testid='hud-factory-headline'
        >
          <StatusGlyph state={headline.glyph} aria-hidden='true' />
          {headline.title}
        </p>
        <p className='mt-1 text-app tabular-nums text-secondary-token'>
          {pulseDetail(pulse, now)}
        </p>
      </header>
      <div className='grid gap-x-12 gap-y-8 lg:grid-cols-5'>
        <div className='min-w-0 space-y-8 lg:col-span-3'>
          <Part
            title='Captains'
            readAt={captains.fresh ? captains.readAt : captains.lastReadAt}
            stale={!captains.fresh}
            now={now}
            testId='hud-factory-captains'
          >
            <Captains view={captains} showDetail={showDetail} now={now} />
            <p
              className='text-2xs text-tertiary-token'
              data-testid='hud-factory-github-watchdog'
            >
              GitHub watchdog: {githubWatchdogRuns ? 'Running' : 'Not running'}
            </p>
          </Part>
          <Part
            title='Waiting on Tim'
            readAt={linearReadAt}
            stale={linearStale}
            now={now}
            testId='hud-factory-waiting'
          >
            {waiting ? (
              <>
                <p className='text-2xl font-semibold tabular-nums text-primary-token'>
                  {waiting.count.toLocaleString('en-US')}
                  {waiting.more ? '+' : ''}
                </p>
                <ul className='space-y-1.5'>
                  {waiting.titles?.slice(0, ROWS_SHOWN).map(ask => (
                    <li
                      key={ask.identifier}
                      className='truncate text-app text-secondary-token'
                      title={ask.title}
                    >
                      {ask.title}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Missing>Linear has not answered yet.</Missing>
            )}
            {showDetail ? (
              <Link
                href={APP_ROUTES.ADMIN_INBOX}
                className='inline-flex items-center gap-1 text-app font-medium text-secondary-token transition-colors hover:text-primary-token'
              >
                Open Inbox
                <ArrowRight className='size-3' aria-hidden='true' />
              </Link>
            ) : null}
          </Part>
        </div>
        <div className='min-w-0 space-y-8 lg:col-span-2'>
          <Part
            title='Shipping'
            readAt={mergeEvidence?.lastSuccessAt ?? null}
            stale={shipping.connection !== 'connected'}
            now={now}
            testId='hud-factory-shipping'
          >
            <Row
              label='Merge Queue'
              value={
                <ShippingCount
                  view={shipping}
                  sourceId='github-native-merge-queue'
                  source='Merge Queue'
                  count={shipping.delivery.mergeQueueDepth}
                  now={now}
                />
              }
            />
            <Row
              label='Merged Today'
              value={
                <ShippingCount
                  view={shipping}
                  sourceId='github-merges'
                  source='GitHub'
                  count={shipping.delivery.merges.today}
                  now={now}
                />
              }
            />
            <MergedToday merges={merges} showDetail={showDetail} now={now} />
          </Part>
          <Part
            title='Design Work Finished'
            readAt={linearReadAt}
            stale={linearStale}
            now={now}
            testId='hud-factory-design'
          >
            {design ? (
              <>
                <ProgressBar
                  value={design.done}
                  max={Math.max(1, design.total)}
                  aria-label='Design Work Finished'
                />
                <p className='text-app tabular-nums text-secondary-token'>
                  {design.done} of {design.total} design tasks done in Linear
                </p>
              </>
            ) : (
              <Missing>Linear has not given a full count.</Missing>
            )}
          </Part>
          <Part
            title='Model Plans'
            readAt={oldestReading(plans)}
            stale={plans?.some(plan => !plan.fresh)}
            now={now}
            testId='hud-factory-plans'
          >
            {plans?.map(plan => (
              <PlanRow key={plan.id} plan={plan} now={now} />
            )) ?? <Missing>Plans could not be read.</Missing>}
            {plans?.length === 0 ? <Missing>No plans reported.</Missing> : null}
          </Part>
        </div>
      </div>
    </section>
  );
}

/** Factory band at the top of Ovie Ops, fed by the two polls Ops already runs. */
export function HudFactoryBand({
  metrics,
  kioskToken,
}: Readonly<{
  readonly metrics: HudMetrics;
  readonly kioskToken: string | null;
}>) {
  const { view } = useHudShippingStateQuery(kioskToken);
  const now = useNowMinute();
  return (
    <HudFactoryBandView
      readings={metrics.factory}
      shipping={view}
      accessMode={metrics.accessMode}
      now={now}
    />
  );
}
