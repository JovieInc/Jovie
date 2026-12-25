import { useId } from 'react';

/** Semantic paint for data marks. Metric labels and deltas use neutral text. */
export const METRIC_COLOR = {
  followers: 'var(--metric-followers)',
  streams: 'var(--metric-streams)',
  revenue: 'var(--metric-revenue)',
  clicks: 'var(--metric-clicks)',
  other: 'var(--metric-other)',
} as const;

export type MetricType = keyof typeof METRIC_COLOR;

export const chartTokens = {
  stroke: 1.5,
  compactStroke: 1,
  cap: 'round',
  join: 'round',
  baseline: 'var(--color-text-tertiary-token)',
} as const;

const WIDTH = 400;
const HEIGHT = 200;
const INSET = 4;

export interface ChartSeries {
  readonly id: string;
  readonly values: readonly (number | null)[];
  readonly metric: MetricType;
  readonly dash?: string;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

// With equally spaced x values, harmonic-mean tangents preserve monotonicity.
// A change of sign or a flat interval has a horizontal tangent.
function tangent(previous: number, next: number) {
  return previous * next > 0 ? (2 * previous * next) / (previous + next) : 0;
}

function monotonePath(points: readonly Point[]) {
  return points
    .map((point, index) => {
      const previous = points[index - 1];
      if (!previous) return `M${point.x},${point.y}`;
      const delta = point.y - previous.y;
      const before = points[index - 2];
      const after = points[index + 1];
      const start = before ? tangent(previous.y - before.y, delta) : delta;
      const end = after ? tangent(delta, after.y - point.y) : delta;
      const step = (point.x - previous.x) / 3;
      return `C${previous.x + step},${previous.y + start / 3} ${point.x - step},${point.y - end / 3} ${point.x},${point.y}`;
    })
    .join(' ');
}

interface LineChartProps {
  readonly series: readonly ChartSeries[];
  readonly form?: 'line' | 'area' | 'sparkline';
  readonly label?: string;
  readonly className?: string;
  readonly width?: number;
  readonly height?: number;
  readonly testId?: string;
  readonly fullBleed?: { line: string; fill: string };
}

export function LineChart({
  series,
  form = 'line',
  label,
  className,
  width,
  height,
  testId,
  fullBleed,
}: LineChartProps) {
  const gradient = useId();
  const insetX = fullBleed ? 0 : INSET;
  let min = 0;
  let max = 0;
  let count = 0;
  for (const { values } of series) {
    count = Math.max(count, values.length);
    for (const value of values) {
      if (value === null || !Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }

  const scale = Math.max(Math.abs(min), max) || 1;
  const span = max / scale - min / scale;
  const x = (index: number) =>
    count <= 1
      ? WIDTH / 2
      : insetX + (index / (count - 1)) * (WIDTH - 2 * insetX);
  const y = (value: number) =>
    span === 0
      ? HEIGHT / 2
      : HEIGHT -
        INSET -
        ((value / scale - min / scale) / span) * (HEIGHT - 2 * INSET);
  const baseline = y(0);
  const stroke =
    form === 'sparkline' ? chartTokens.compactStroke : chartTokens.stroke;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio='none'
      className={className}
      width={width ?? '100%'}
      height={height ?? '100%'}
      data-testid={testId}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{label}</title>}
      {fullBleed ? (
        <defs>
          <linearGradient id={gradient} x2='0' y2='1'>
            <stop stopColor={fullBleed.fill} stopOpacity={0.34} />
            <stop offset='1' stopColor={fullBleed.fill} stopOpacity={0} />
          </linearGradient>
        </defs>
      ) : (
        <line
          x1={INSET}
          x2={WIDTH - INSET}
          y1={baseline}
          y2={baseline}
          stroke={chartTokens.baseline}
          opacity={0.2}
          vectorEffect='non-scaling-stroke'
        />
      )}
      {series.map(({ id, values, metric, dash }) => {
        const color = METRIC_COLOR[metric];
        const segments: Point[][] = [];
        let segment: Point[] = [];
        values.forEach((value, valueIndex) => {
          if (value === null || !Number.isFinite(value)) {
            if (segment.length) segments.push(segment);
            segment = [];
          } else {
            segment.push({ x: x(valueIndex), y: y(value) });
          }
        });
        if (segment.length) segments.push(segment);
        return (
          <g key={id}>
            {segments.map(points => {
              const first = points[0];
              if (!first) return null;
              const last = points[points.length - 1] ?? first;
              const path = monotonePath(points);
              return (
                <g key={first.x}>
                  {points.length === 1 ? (
                    <circle cx={first.x} cy={first.y} r={stroke} fill={color} />
                  ) : (
                    <>
                      {form === 'area' && (
                        <path
                          d={`${path} L${last.x},${baseline} L${first.x},${baseline} Z`}
                          fill={fullBleed ? `url(#${gradient})` : color}
                          opacity={fullBleed ? 1 : 0.12}
                        />
                      )}
                      <path
                        d={path}
                        fill='none'
                        stroke={fullBleed?.line ?? color}
                        strokeWidth={fullBleed ? 1.6 : stroke}
                        strokeDasharray={dash}
                        strokeLinecap={chartTokens.cap}
                        strokeLinejoin={chartTokens.join}
                        vectorEffect='non-scaling-stroke'
                      />
                    </>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
