'use client';

import { cn } from '@jovie/ui/lib/utils';
import * as React from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './tooltip';

/**
 * StatusGlyph — the single owner for status-as-glyph (Pen `jAcP1`
 * atom.status-pill; design decision D5, JOV-6841).
 *
 * Glyph + optional label + tooltip. No visible status word is rendered
 * unless `label` is passed; the state is always exposed via `aria-label`
 * and the tooltip. Red and green are reserved for `error` and `success`.
 *
 * Fill states: empty / quarter / half / three-quarter / full / check / x.
 * Specialized fills (task stage `F0ZYd`, presence `Y8zgo`) are selections
 * of this state map, not separate components.
 */

export const STATUS_GLYPH_STATES = [
  'blocked',
  'canceled',
  'cancelled',
  'done',
  'error',
  'failed',
  'idle',
  'in_progress',
  'in_review',
  'pending',
  'succeeded',
  'success',
  'todo',
  'unknown',
  'warning',
  'working',
] as const;

export type StatusGlyphState = (typeof STATUS_GLYPH_STATES)[number];

/** StatusGlyph state for queued / backlog / unstarted task rows. */
export const STATUS_GLYPH_QUEUED: StatusGlyphState = 'todo';

export type StatusGlyphSize = 'sm' | 'md';
export type StatusGlyphFill =
  | 'dots'
  | 'empty'
  | 'quarter'
  | 'half'
  | 'three-quarter'
  | 'full'
  | 'check'
  | 'x';

interface StatusGlyphStateSpec {
  readonly fill: StatusGlyphFill;
  readonly tone: string;
  readonly label: string;
  /** Dashed ring for the empty fill (blocked reads as "contained", not blank). */
  readonly dashed?: boolean;
}

export const STATUS_GLYPH_STATE_SPECS: Record<
  StatusGlyphState,
  StatusGlyphStateSpec
> = {
  cancelled: { fill: 'x', tone: 'text-tertiary-token', label: 'Cancelled' },
  failed: { fill: 'x', tone: 'text-error', label: 'Failed' },
  idle: { fill: 'empty', tone: 'text-tertiary-token', label: 'Idle' },
  pending: {
    fill: 'empty',
    tone: 'text-secondary-token',
    label: 'Pending',
    dashed: true,
  },
  succeeded: { fill: 'check', tone: 'text-success', label: 'Succeeded' },
  unknown: {
    fill: 'empty',
    tone: 'text-tertiary-token',
    label: 'Status unknown',
    dashed: true,
  },
  working: {
    fill: 'dots',
    tone: 'text-secondary-token',
    label: 'Working',
  },
  todo: { fill: 'empty', tone: 'text-tertiary-token', label: 'To do' },
  in_progress: { fill: 'quarter', tone: 'text-warning', label: 'In progress' },
  in_review: {
    fill: 'half',
    tone: 'text-success',
    label: 'In review',
  },
  done: { fill: 'check', tone: 'text-success', label: 'Done' },
  canceled: { fill: 'x', tone: 'text-tertiary-token', label: 'Canceled' },
  blocked: {
    fill: 'empty',
    tone: 'text-warning',
    label: 'Blocked',
    dashed: true,
  },
  warning: { fill: 'full', tone: 'text-warning', label: 'Warning' },
  success: { fill: 'check', tone: 'text-success', label: 'Success' },
  error: { fill: 'x', tone: 'text-error', label: 'Error' },
};

const SIZE_CLASS: Record<StatusGlyphSize, string> = {
  sm: 'h-3 w-3',
  md: 'h-4 w-4',
};

const VIEW = 16;
const CENTER = VIEW / 2;
const RING_R = 6.25;
const FILL_R = 4.75;
const STROKE = 1.5;
/** Dashed ring shared by empty dashed states (queued / pending). */
const DASHED_RING = '2.6 2';

/** Dot-matrix grid for the live "working" indicator (2×4). */
const WORKING_DOT_POSITIONS: ReadonlyArray<readonly [number, number]> = [
  [6.35, 4.75],
  [9.65, 4.75],
  [6.35, 6.55],
  [9.65, 6.55],
  [6.35, 8.35],
  [9.65, 8.35],
  [6.35, 10.15],
  [9.65, 10.15],
];

/** Pie-sector path for a fractional fill, sweeping clockwise from 12 o'clock. */
function sectorPath(fraction: number): string {
  const angle = (fraction * 360 - 90) * (Math.PI / 180);
  const x = CENTER + FILL_R * Math.cos(angle);
  const y = CENTER + FILL_R * Math.sin(angle);
  const largeArc = fraction > 0.5 ? 1 : 0;
  return `M ${CENTER} ${CENTER} L ${CENTER} ${CENTER - FILL_R} A ${FILL_R} ${FILL_R} 0 ${largeArc} 1 ${x} ${y} Z`;
}

function GlyphMark({
  spec,
  size,
  animateDots,
}: {
  readonly animateDots: boolean;
  readonly spec: StatusGlyphStateSpec;
  readonly size: StatusGlyphSize;
}) {
  const ring = (
    <circle
      cx={CENTER}
      cy={CENTER}
      r={RING_R}
      fill='none'
      stroke='currentColor'
      strokeWidth={STROKE}
      strokeDasharray={spec.dashed ? DASHED_RING : undefined}
    />
  );
  return (
    <svg
      aria-hidden='true'
      focusable='false'
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      className={cn('shrink-0', SIZE_CLASS[size], spec.tone)}
      data-fill={spec.fill}
    >
      {spec.fill === 'dots' ? (
        <>
          {ring}
          {WORKING_DOT_POSITIONS.map(([cx, cy], index) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={0.55}
              fill='currentColor'
              className={cn(animateDots && 'motion-safe:animate-pulse')}
              style={
                animateDots ? { animationDelay: `${index * 90}ms` } : undefined
              }
            />
          ))}
        </>
      ) : spec.fill === 'empty' ? (
        ring
      ) : spec.fill === 'full' ? (
        <circle cx={CENTER} cy={CENTER} r={FILL_R} fill='currentColor' />
      ) : spec.fill === 'check' ? (
        <>
          <circle cx={CENTER} cy={CENTER} r={FILL_R} fill='currentColor' />
          <path
            d='M 5.4 8.2 L 7.3 10.1 L 10.7 6.1'
            fill='none'
            stroke='var(--color-bg-primary, Canvas)'
            strokeWidth={1.4}
            strokeLinecap='round'
            strokeLinejoin='round'
          />
        </>
      ) : spec.fill === 'x' ? (
        <>
          {ring}
          <path
            d='M 5.8 5.8 L 10.2 10.2 M 10.2 5.8 L 5.8 10.2'
            stroke='currentColor'
            strokeWidth={STROKE}
            strokeLinecap='round'
          />
        </>
      ) : (
        <>
          {ring}
          <path
            d={sectorPath(
              spec.fill === 'quarter' ? 0.25 : spec.fill === 'half' ? 0.5 : 0.75
            )}
            fill='currentColor'
          />
        </>
      )}
    </svg>
  );
}

export interface StatusGlyphProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Semantic state; selects the glyph fill and tone. */
  readonly state: StatusGlyphState;
  readonly size?: StatusGlyphSize;
  /**
   * Optional visible label. When omitted, the state is conveyed only by the
   * glyph, its `aria-label`, and the tooltip — never by a visible word.
   */
  readonly label?: string;
  /**
   * Overrides the tooltip + `aria-label` copy when a domain-specific phrase
   * is clearer than the generic state name (e.g. "Auto-synced provider
   * link"). Never rendered visibly.
   */
  readonly tooltipLabel?: string;
  /**
   * Puts the glyph in the tab order so keyboard users can open its tooltip
   * (APG Tooltip). Off by default: glyphs usually sit inside rows, tiles or
   * buttons, where a second tab stop would nest one control in another. Turn
   * it on where the glyph stands alone and the tooltip carries words the
   * page shows nowhere else. Ignored when the glyph is `aria-hidden`.
   */
  readonly focusable?: boolean;
}

export function StatusGlyph({
  state,
  size = 'md',
  label,
  tooltipLabel,
  focusable = false,
  className,
  ...props
}: StatusGlyphProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = React.useState(false);
  const working = state === 'working';
  React.useEffect(() => {
    if (!working || !ref.current || !globalThis.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry?.isIntersecting ?? false);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [working]);
  const spec = STATUS_GLYPH_STATE_SPECS[state];
  const accessibleLabel = tooltipLabel ?? label ?? spec.label;
  const hidden =
    props['aria-hidden'] === true || props['aria-hidden'] === 'true';
  const inTabOrder = focusable && !hidden;
  const animateDots = working && visible;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            ref={ref}
            role='img'
            aria-label={accessibleLabel}
            data-status-glyph={state}
            className={cn(
              'inline-flex items-center gap-1.5 align-middle',
              inTabOrder &&
                'rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page',
              className
            )}
            {...props}
            tabIndex={inTabOrder ? 0 : props.tabIndex}
          >
            <GlyphMark spec={spec} size={size} animateDots={animateDots} />
            {label ? (
              <span className='text-2xs leading-none text-secondary-token'>
                {label}
              </span>
            ) : null}
          </span>
        </TooltipTrigger>
        <TooltipContent side='top'>{accessibleLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
