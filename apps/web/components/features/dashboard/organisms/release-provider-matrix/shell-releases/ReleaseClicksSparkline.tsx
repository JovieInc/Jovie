import { LineChart } from '@jovie/ui/charts/line-chart';
import { memo } from 'react';

const width = 60;
const height = 16;

/**
 * Real 7-day click series as a 60x16 line. Click metric stroke, no fill. Renders
 * nothing without a real series (fewer than 2 points or all zero), so rows
 * never show invented data.
 */
export const ReleaseClicksSparkline = memo(function ReleaseClicksSparkline({
  series,
}: {
  readonly series: readonly number[] | null | undefined;
}) {
  if (!series || series.length < 2 || !series.some(v => v > 0)) return null;
  return (
    <LineChart
      form='sparkline'
      series={[{ id: 'clicks', values: series, metric: 'clicks' }]}
      width={width}
      height={height}
      testId='shell-release-sparkline'
      className='shrink-0'
    />
  );
});
