'use client';

import { HostDrawnInput } from '@jovie/ui';
import { LineChart } from '@jovie/ui/charts/line-chart';
import { useState } from 'react';
import {
  type AudienceOverviewSummary,
  audiencePeopleNoun,
  describeAudienceGrowth,
  formatAudienceCount,
} from '@/lib/audience/overview';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
export type AudienceOverviewProps = AudienceOverviewSummary;

export function AudienceOverview({
  peopleCount,
  baseline,
  growth,
  nowMs,
}: Readonly<AudienceOverviewProps>) {
  const [point, setPoint] = useState<number | null>(null);
  const end = growth.length;
  const values = [baseline, ...growth];
  const date = (index: number) =>
    dateFormat.format(nowMs - (end - index) * 86400000);
  const active = point ?? end;
  const count = values[active] ?? peopleCount;
  const detail = `${date(active)} · ${formatAudienceCount(count)} ${audiencePeopleNoun(count)}`;
  const gain = peopleCount - baseline;
  return (
    <section
      data-testid='audience-overview'
      aria-labelledby='audience-overview-count'
      className='py-4 text-app tabular-nums text-secondary-token'
    >
      <div className='px-5 md:px-7'>
        <p id='audience-overview-count' className='flex items-baseline gap-2'>
          <span className='text-3xl tabular-nums tracking-tight text-primary-token'>
            {formatAudienceCount(peopleCount)}
          </span>{' '}
          {audiencePeopleNoun(peopleCount)}
        </p>
        <p className='mt-1'>{describeAudienceGrowth(gain)}</p>
      </div>
      {gain >= 2 && (
        <>
          <div className='relative mt-6 h-28 md:h-40' dir='ltr'>
            <div className='absolute inset-x-0 top-6 bottom-0 overflow-hidden'>
              <LineChart
                series={[
                  {
                    id: 'people',
                    metric: 'other',
                    values: values.map(n => n - baseline),
                  },
                ]}
                form='area'
                label={`People over the last ${end} days, from ${formatAudienceCount(baseline)} to ${formatAudienceCount(peopleCount)}`}
                testId='audience-overview-growth'
              />
            </div>
            <span className='absolute tabular-nums left-5 bottom-5 md:left-7'>
              {formatAudienceCount(baseline)}
            </span>
            <span className='absolute tabular-nums top-0 right-5 md:right-7'>
              {formatAudienceCount(peopleCount)}
            </span>
            {point !== null && (
              <div
                className='pointer-events-none absolute inset-y-0 border-l border-default'
                style={{ left: `${1 + (98 * active) / end}%` }}
              >
                <span
                  className={`absolute whitespace-nowrap rounded-md bg-surface-1 p-2 text-primary-token ${active > end / 2 ? 'right-0' : 'left-0'}`}
                >
                  {detail}
                </span>
              </div>
            )}
            <div className='absolute inset-0 grid opacity-0'>
              <HostDrawnInput
                type='range'
                aria-label='People By Date'
                aria-valuetext={detail}
                min={0}
                max={end}
                value={active}
                onFocus={() => setPoint(p => p ?? end)}
                onBlur={() => setPoint(null)}
                onChange={event => setPoint(event.currentTarget.valueAsNumber)}
                onPointerMove={event => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setPoint(
                    Math.max(
                      0,
                      Math.min(
                        end,
                        Math.round(
                          (((event.clientX - rect.left) / rect.width - 0.01) *
                            end) /
                            0.98
                        )
                      )
                    )
                  );
                }}
                onPointerLeave={event => {
                  if (
                    event.pointerType === 'mouse' &&
                    !event.currentTarget.matches(':focus-visible')
                  )
                    setPoint(null);
                }}
                className='w-full cursor-crosshair'
              />
            </div>
          </div>
          <div
            className='mt-2 flex justify-between px-5 text-xs md:px-7'
            dir='ltr'
          >
            <span>{date(0)}</span>
            <span className='hidden md:inline'>{date(22)}</span>
            <span>{date(45)}</span>
            <span className='hidden md:inline'>{date(67)}</span>
            <span>Today</span>
          </div>
        </>
      )}
    </section>
  );
}
