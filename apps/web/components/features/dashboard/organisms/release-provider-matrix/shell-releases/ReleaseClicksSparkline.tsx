import { memo } from 'react';

const WIDTH = 60;
const HEIGHT = 16;
const PAD = 1.5;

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
  const x = (i: number) => PAD + (i * (WIDTH - PAD * 2)) / (series.length - 1);
  const y = (v: number) => HEIGHT - PAD - (v / max) * (HEIGHT - PAD * 2);
  const d = series
    .map(
      (v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
    )
    .join(' ');
  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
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
