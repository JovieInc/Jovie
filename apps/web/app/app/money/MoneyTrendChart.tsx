'use client';

import { LineChart, METRIC_COLOR } from '@jovie/ui/charts/line-chart';
import { useMemo, useState } from 'react';
import type { MoneyTrendPoint } from '@/lib/finance/metrics';

const WINDOWS = [
  { id: '30d', label: '30D', days: 30 },
  { id: '90d', label: '90D', days: 90 },
  { id: '1y', label: '1Y', days: 365 },
  { id: 'all', label: 'All', days: Number.POSITIVE_INFINITY },
] as const;

type WindowId = (typeof WINDOWS)[number]['id'];

const SERIES = [
  { key: 'income', label: 'Income', metric: 'revenue', dash: undefined },
  {
    key: 'personalExpenses',
    label: 'Personal Spend',
    metric: 'other',
    dash: '1 3',
  },
  {
    key: 'creatorExpenses',
    label: 'Creator Spend',
    metric: 'other',
    dash: '3 3',
  },
  { key: 'netCashFlow', label: 'Net Cash Flow', metric: 'other', dash: '6 3' },
  { key: 'cashBalance', label: 'Cash Balance', metric: 'other', dash: '9 3' },
] as const;

type SeriesKey = (typeof SERIES)[number]['key'];

function sliceWindow(points: MoneyTrendPoint[], days: number) {
  if (!Number.isFinite(days)) return points;
  const cutoff = new Date(Date.now() - days * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return points.filter(p => p.date >= cutoff);
}

export function MoneyTrendChart({
  points,
}: {
  readonly points: MoneyTrendPoint[];
}) {
  const [windowId, setWindowId] = useState<WindowId>('90d');
  const [visible, setVisible] = useState<ReadonlySet<SeriesKey>>(
    () => new Set(SERIES.map(s => s.key))
  );

  const window = WINDOWS.find(w => w.id === windowId) ?? WINDOWS[1];
  const data = useMemo(
    () => sliceWindow(points, window.days),
    [points, window.days]
  );

  const plotted = useMemo(
    () =>
      SERIES.filter(series => visible.has(series.key)).map(series => ({
        id: series.key,
        metric: series.metric,
        dash: series.dash,
        values: data.map(point => point[series.key]),
      })),
    [data, visible]
  );

  const toggle = (key: SeriesKey) => {
    setVisible(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div data-testid='money-trend-chart'>
      <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
        <fieldset className='flex gap-1 border-0 p-0 m-0 min-w-0'>
          <legend className='sr-only'>Time window</legend>
          {WINDOWS.map(w => (
            <button
              key={w.id}
              type='button'
              aria-pressed={windowId === w.id}
              onClick={() => setWindowId(w.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                windowId === w.id
                  ? 'bg-surface-2 text-primary-token'
                  : 'text-tertiary-token hover:text-secondary-token'
              }`}
            >
              {w.label}
            </button>
          ))}
        </fieldset>
        <fieldset className='flex flex-wrap gap-2 border-0 p-0 m-0 min-w-0'>
          <legend className='sr-only'>Series</legend>
          {SERIES.map(s => (
            <button
              key={s.key}
              type='button'
              aria-pressed={visible.has(s.key)}
              onClick={() => toggle(s.key)}
              className='flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-secondary-token'
            >
              <svg
                aria-hidden='true'
                width='16'
                height='8'
                opacity={visible.has(s.key) ? 1 : 0.25}
              >
                <line
                  x1='0'
                  x2='16'
                  y1='4'
                  y2='4'
                  stroke={METRIC_COLOR[s.metric]}
                  strokeDasharray={s.dash}
                />
              </svg>
              {s.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className='flex h-56 flex-col'>
        <div className='min-h-0 flex-1'>
          <LineChart
            series={plotted}
            label={`Money trend, ${window.label} window. ${data.length} daily points.`}
          />
        </div>
        <div className='flex h-5 justify-between text-3xs text-tertiary-token tabular-nums'>
          <span>{data[0]?.date}</span>
          <span>{data.length > 1 ? data.at(-1)?.date : null}</span>
        </div>
      </div>
    </div>
  );
}
