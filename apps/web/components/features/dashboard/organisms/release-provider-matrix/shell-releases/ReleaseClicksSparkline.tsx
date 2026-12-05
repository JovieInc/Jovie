import { memo } from 'react';

const width = 60;
const height = 16;
const pad = 1.5;

/**
 * Real 7-day click series as a 60x16 line. Ion accent stroke, no fill. Renders
 * nothing without a real series (fewer than 2 points or all zero), so rows
 * never show invented data.
 */
export const ReleaseClicksSparkline = memo(function ReleaseClicksSparkline({
  series,
}: {
  readonly series: readonly number[] | null | undefined;
}) {
  if (!series || series.length < 2 || !series.some(v => v > 0)) return null;
  const max = Math.max(...series);
  const x = (i: number) => pad + (i * (width - pad * 2)) / (series.length - 1);
  const y = (v: number) => height - pad - (v / max) * (height - pad * 2);
  const d = series
    .map(
      (v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
    )
    .join(' ');
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden='true'
      data-testid='shell-release-sparkline'
      className='shrink-0'
    >
      <path
        d={d}
        fill='none'
        stroke='var(--color-accent-blue)'
        strokeWidth={1.5}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  );
});
