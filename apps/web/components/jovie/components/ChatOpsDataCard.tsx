'use client';

import { Activity } from 'lucide-react';
import { ContentMetricDelta } from '@/components/molecules/ContentMetricDelta';
import { FunnelTracker } from '@/components/molecules/FunnelTracker';
import { computeRatePercent } from '@/lib/analytics/metrics';
import {
  isOpsCardWithoutData,
  NOT_MEASURED_LABEL,
  opsCardSupportingFacts,
  type SummerOpsCard,
  type SummerOpsCardFact,
  type SummerOpsCardTone,
} from '@/lib/ovie/ops-card';
import { cn } from '@/lib/utils';
import { ChatToolSurface } from './ChatToolSurface';

const TONE_DOT: Record<SummerOpsCardTone, string> = {
  good: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-error',
  neutral: 'bg-subtle',
};

const TONE_LABEL: Record<SummerOpsCardTone, string> = {
  good: 'Healthy',
  warn: 'Needs attention',
  bad: 'Problem',
  neutral: 'No status',
};

/** A plain line under the header when the numbers can't be taken at face value. */
const STATE_NOTICE: Partial<Record<SummerOpsCard['state'], string>> = {
  stale: 'These numbers may be out of date.',
  degraded: 'Some sources did not answer, so parts may be missing.',
  disconnected: 'The source is disconnected, so nothing was measured.',
  unavailable: 'The source could not be read, so nothing was measured.',
  unauthorized: 'Summer has no access to this source, so nothing was measured.',
  unknown: 'Summer could not tell how current these numbers are.',
};

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

function formatPointValue(value: number, unit: string | undefined): string {
  if (unit === 'USD') return usd.format(value);
  return value.toLocaleString('en-US');
}

function isMeasured(fact: SummerOpsCardFact): boolean {
  return fact.value !== NOT_MEASURED_LABEL;
}

function deltaLabel(fact: SummerOpsCardFact): string | undefined {
  if (!fact.delta) return undefined;
  return [fact.delta.value, fact.delta.basis].filter(Boolean).join(' ');
}

function FactFooter({ fact }: Readonly<{ fact: SummerOpsCardFact }>) {
  const line = [fact.was ? `Was ${fact.was}` : null, fact.target ?? null]
    .filter(Boolean)
    .join(' · ');
  if (!line && !fact.detail) return null;
  return (
    <p className='mt-0.5 truncate text-2xs leading-4 tabular-nums text-tertiary-token'>
      {[line, fact.detail].filter(Boolean).join(' · ')}
    </p>
  );
}

function ToneDot({ tone }: Readonly<{ tone: SummerOpsCardTone }>) {
  return (
    <span
      aria-label={TONE_LABEL[tone]}
      className={cn('size-1.5 shrink-0 rounded-full', TONE_DOT[tone])}
      role='img'
    />
  );
}

function OpsCardHero({ fact }: Readonly<{ fact: SummerOpsCardFact }>) {
  const measured = isMeasured(fact);
  return (
    <div className='mt-4' data-testid='chat-ops-data-card-hero'>
      <div className='flex items-center gap-1.5'>
        <p className='text-2xs font-medium leading-4 text-tertiary-token'>
          {fact.label}
        </p>
        {fact.tone ? <ToneDot tone={fact.tone} /> : null}
      </div>
      <div className='mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1'>
        <p
          className={cn(
            'font-semibold leading-none tracking-tight tabular-nums',
            measured
              ? 'text-4xl text-primary-token'
              : 'text-lg text-tertiary-token'
          )}
          data-measured={measured}
        >
          {fact.value}
        </p>
        {measured && fact.delta ? (
          <div className='inline-flex items-baseline gap-1.5'>
            <ContentMetricDelta
              value={fact.delta.value}
              direction={fact.delta.direction}
              polarity={fact.delta.polarity}
              aria-label={deltaLabel(fact)}
              data-testid='chat-ops-data-card-hero-delta'
            />
            {fact.delta.basis ? (
              <span
                aria-hidden='true'
                className='text-xs leading-4 text-tertiary-token'
              >
                {fact.delta.basis}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <FactFooter fact={fact} />
    </div>
  );
}

function OpsCardFactTile({ fact }: Readonly<{ fact: SummerOpsCardFact }>) {
  const measured = isMeasured(fact);
  return (
    <div
      className='min-w-0 rounded-lg bg-surface-1 px-3 py-2'
      data-measured={measured}
      data-tone={fact.tone ?? 'none'}
    >
      <dt className='flex items-center justify-between gap-2 text-2xs font-medium leading-4 text-tertiary-token'>
        <span className='truncate'>{fact.label}</span>
        {fact.tone ? <ToneDot tone={fact.tone} /> : null}
      </dt>
      <dd className='mt-0.5 min-w-0'>
        <div className='flex min-w-0 items-baseline gap-2'>
          <span
            className={cn(
              'truncate font-semibold leading-6 tabular-nums',
              measured
                ? 'text-lg text-primary-token'
                : 'text-sm text-tertiary-token'
            )}
          >
            {fact.value}
          </span>
          {measured && fact.delta ? (
            <ContentMetricDelta
              value={fact.delta.value}
              direction={fact.delta.direction}
              polarity={fact.delta.polarity}
              aria-label={deltaLabel(fact)}
              className='text-2xs'
              iconClassName='h-3 w-3'
              data-testid='chat-ops-data-card-fact-delta'
            />
          ) : null}
        </div>
        <FactFooter fact={fact} />
      </dd>
    </div>
  );
}

const STATE_LABELS: Record<SummerOpsCard['state'], string> = {
  fresh: 'Live',
  stale: 'Stale',
  degraded: 'Degraded',
  disconnected: 'Disconnected',
  unavailable: 'Unavailable',
  unauthorized: 'Unauthorized',
  unknown: 'Unknown',
};

function formatObservedAt(observedAt: string | null): string | null {
  if (!observedAt) return null;
  const ms = Date.parse(observedAt);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatKindLabel(kind: string): string {
  const label = kind.replaceAll('-', ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function seriesMax(card: SummerOpsCard): number {
  return Math.max(1, ...(card.series?.points.map(point => point.value) ?? []));
}

export interface ChatOpsDataCardProps {
  readonly card: SummerOpsCard;
  /** One-line receipt summary shown under the title when present. */
  readonly summary?: string;
}

/**
 * Editorial card for shared operational data in the founder chat
 * (JOV-6708): Summer tool receipts carry a `summer.ops-card.v1` payload and
 * this renders it: an optional hero number with its change, metric tiles
 * with tone dots, and a neutral bar chart when a measured series is present.
 * Only values emitted in the payload are shown, a card with nothing
 * measured never draws a chart, and stale or degraded data says so.
 */
export function ChatOpsDataCard({ card, summary }: ChatOpsDataCardProps) {
  const observed = formatObservedAt(card.observedAt);
  const max = seriesMax(card);
  const facts = opsCardSupportingFacts(card);
  const notice = STATE_NOTICE[card.state];
  // A card with nothing measured never draws a chart, whatever it carries.
  const series = isOpsCardWithoutData(card) ? null : card.series;

  return (
    <ChatToolSurface>
      <section
        className='w-full max-w-3xl px-4 py-4'
        aria-label={card.title}
        data-testid='chat-ops-data-card'
        data-card-kind={card.kind}
        data-card-state={card.state}
      >
        <div className='flex items-start justify-between gap-3'>
          <div className='flex min-w-0 items-start gap-2'>
            <div className='flex h-5 w-5 shrink-0 items-center justify-center text-tertiary-token'>
              <Activity className='h-3.5 w-3.5' strokeWidth={2} />
            </div>
            <div className='min-w-0'>
              <p className='text-2xs font-medium tracking-wide text-tertiary-token'>
                {formatKindLabel(card.kind)}
              </p>
              <p className='mt-0.5 text-sm font-semibold leading-5 text-primary-token'>
                {card.title}
              </p>
            </div>
          </div>
          <span
            data-testid='chat-ops-data-card-state'
            data-state={card.state}
            className={cn(
              'inline-flex shrink-0 items-center rounded-full border border-subtle bg-surface-0 px-2 py-0.5 text-2xs font-caption text-secondary-token',
              card.state === 'fresh' && 'text-primary-token'
            )}
          >
            {STATE_LABELS[card.state]}
          </span>
        </div>

        {summary || card.summary ? (
          <p className='mt-1.5 text-xs leading-5 text-secondary-token'>
            {summary ?? card.summary}
          </p>
        ) : null}

        {notice ? (
          <p
            className='mt-1.5 text-xs leading-5 text-tertiary-token'
            data-testid='chat-ops-data-card-notice'
            role='status'
          >
            {notice}
          </p>
        ) : null}

        {card.hero ? <OpsCardHero fact={card.hero} /> : null}

        {card.funnel ? (
          <div className='mt-3'>
            <FunnelTracker view={card.funnel} hideTitle />
          </div>
        ) : null}

        {facts.length > 0 ? (
          <dl
            className='mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3'
            data-testid='chat-ops-data-card-facts'
          >
            {facts.map(fact => (
              <OpsCardFactTile key={fact.label} fact={fact} />
            ))}
          </dl>
        ) : null}

        {series ? (
          <div className='mt-4' data-testid='chat-ops-data-card-chart'>
            <p className='text-2xs font-medium leading-4 text-tertiary-token'>
              {series.label}
              {series.unit ? ` (${series.unit})` : ''}
            </p>
            <ul
              className='mt-1.5 flex flex-col gap-1.5'
              aria-label={`${series.label}: ${series.points
                .map(
                  point =>
                    `${point.label} ${formatPointValue(point.value, series.unit)}`
                )
                .join(', ')}`}
            >
              {series.points.map(point => (
                <li key={point.label} className='flex items-center gap-2'>
                  <span className='w-28 shrink-0 truncate text-2xs leading-4 text-tertiary-token'>
                    {point.label}
                  </span>
                  <span className='h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-0'>
                    <span
                      className='block h-full rounded-full bg-primary-token/60'
                      style={{
                        width: `${Math.max(2, computeRatePercent(point.value, max))}%`,
                      }}
                    />
                  </span>
                  <span className='w-16 shrink-0 text-right text-2xs font-medium leading-4 text-primary-token tabular-nums'>
                    {formatPointValue(point.value, series.unit)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className='mt-3 flex items-center justify-between gap-3 border-subtle border-t pt-2'>
          <p className='text-2xs leading-4 text-tertiary-token'>
            {observed ? `Observed ${observed}` : 'Observation time unavailable'}
            {card.source ? ` · ${card.source}` : ''}
          </p>
        </div>
      </section>
    </ChatToolSurface>
  );
}
