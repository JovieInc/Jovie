'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import {
  ContentChartSkeleton,
  ContentChartState,
} from '@/components/molecules/ContentChartState';
import { ContentMetricDelta } from '@/components/molecules/ContentMetricDelta';
import { ContentMetricStat } from '@/components/molecules/ContentMetricStat';
import { DataValue } from '@/components/organisms/table/cells/DataValue';
import type { AdminUsagePoint } from '@/lib/admin/types';
import { DATA_SERIES, directionOf } from '@/lib/design/metric-tone';
import { formatDataNumber } from '@/lib/utils/format-number';

const LazyLineChart = dynamic(
  () =>
    import('recharts').then(mod => {
      const { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } = mod;

      function RechartsLineChart({
        data,
      }: {
        readonly data: { date: string; users: number }[];
      }) {
        return (
          <LineChart
            data={data}
            margin={{ top: 5, right: 5, left: 5, bottom: 5 }}
            width={800}
            height={256}
          >
            <CartesianGrid
              strokeDasharray='3 3'
              vertical={false}
              stroke='var(--linear-border-subtle)'
              opacity={0.3}
            />
            <XAxis
              dataKey='date'
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'var(--linear-text-tertiary)' }}
            />
            <YAxis
              tickFormatter={(value: number) =>
                formatDataNumber(value, { notation: 'compact' })
              }
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: 'var(--linear-text-tertiary)' }}
            />
            <Tooltip
              formatter={value => [
                formatDataNumber(typeof value === 'number' ? value : null),
                'Daily active users',
              ]}
            />
            <Line
              type='monotone'
              dataKey='users'
              stroke={DATA_SERIES.primary}
              strokeWidth={2}
              dot={{
                fill: DATA_SERIES.primary,
                r: 3,
                strokeWidth: 0,
              }}
              activeDot={{
                r: 5,
                fill: DATA_SERIES.primary,
                strokeWidth: 0,
              }}
            />
          </LineChart>
        );
      }

      return RechartsLineChart;
    }),
  {
    ssr: false,
    loading: () => (
      <ContentChartSkeleton
        label='Loading Daily Active Users Chart'
        testId='admin-usage-chart-loading'
      />
    ),
  }
);

interface MetricsChartProps {
  readonly points: AdminUsagePoint[];
}

export function MetricsChart({ points }: Readonly<MetricsChartProps>) {
  const chartData = useMemo(
    () =>
      points.map(point => ({
        date: point.label,
        users: point.value,
      })),
    [points]
  );

  const stats = useMemo(() => {
    if (chartData.length === 0) return null;
    const latest = chartData[chartData.length - 1];
    if (!latest) return null;
    const start = chartData[0];
    const delta = latest.users - start.users;
    const deltaRatio = start.users > 0 ? delta / start.users : 0;
    const avgUsers = Math.round(
      chartData.reduce((acc, point) => acc + point.users, 0) / chartData.length
    );
    const maxUsers = Math.max(...chartData.map(point => point.users));
    return { latest, deltaRatio, avgUsers, maxUsers };
  }, [chartData]);

  const deltaValue = stats
    ? formatDataNumber(stats.deltaRatio, { kind: 'percent', signed: true })
    : null;

  return (
    <div className='space-y-4'>
      <div className='flex items-start justify-between'>
        <MetricsChartHeader />
        {stats && deltaValue ? (
          <ContentMetricDelta
            direction={
              deltaValue === '0%' ? 'flat' : directionOf(stats.deltaRatio)
            }
            polarity='neutral'
            value={deltaValue === '0%' ? '0' : deltaValue}
            aria-label={`Daily active users changed by ${deltaValue}`}
          />
        ) : null}
      </div>

      <div className='h-64'>
        {stats ? (
          <LazyLineChart data={chartData} />
        ) : (
          <ContentChartState
            state='empty'
            title='No usage data'
            message='No usage data available yet.'
            testId='admin-usage-chart-empty'
          />
        )}
      </div>

      <div
        className={`grid gap-4 sm:grid-cols-3${stats ? '' : ' invisible'}`}
        aria-hidden={!stats || undefined}
        data-testid='admin-usage-chart-summary'
      >
        <ContentMetricStat
          label='Current DAU'
          value={
            <DataValue
              value={stats?.latest.users}
              format={{ notation: 'compact' }}
            />
          }
          valueClassName='text-2xl'
        />
        <ContentMetricStat
          label='Average DAU'
          value={
            <DataValue
              value={stats?.avgUsers}
              format={{ notation: 'compact' }}
            />
          }
          valueClassName='text-2xl'
        />
        <ContentMetricStat
          label='Peak Day'
          value={
            <DataValue
              value={stats?.maxUsers}
              format={{ notation: 'compact' }}
            />
          }
          valueClassName='text-2xl'
        />
      </div>
    </div>
  );
}

function MetricsChartHeader() {
  return (
    <div>
      <h3 className='text-sm font-medium text-primary-token'>
        Daily Active Users
      </h3>
      <p className='text-2xs text-tertiary-token'>Last 14 days</p>
    </div>
  );
}
