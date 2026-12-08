'use client';

import { cn } from '@jovie/ui/lib/utils';
import * as React from 'react';
import type { StatusGlyphSize } from './status-glyph';

const SIZE_CLASS: Record<StatusGlyphSize, string> = {
  sm: 'h-3 w-3',
  md: 'h-4 w-4',
};

const VIEW = 16;
const CENTER = VIEW / 2;
const RING_R = 6.25;
const STROKE = 1.5;

export interface ProgressAggregateGlyphProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  readonly completed: number;
  readonly total: number;
  readonly size?: StatusGlyphSize;
  /** When true, renders the `completed/total` fraction beside the ring. */
  readonly showFraction?: boolean;
}

function clampFraction(completed: number, total: number): number {
  if (!Number.isFinite(completed) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(Math.max(completed / total, 0), 1);
}

export function ProgressAggregateGlyph({
  completed,
  total,
  size = 'md',
  showFraction = true,
  className,
  ...props
}: ProgressAggregateGlyphProps) {
  const fraction = clampFraction(completed, total);
  const circumference = 2 * Math.PI * RING_R;
  const arcLength = circumference * fraction;
  const label = `${completed} of ${total} complete`;

  return (
    <span
      role='img'
      aria-label={label}
      data-progress-aggregate-glyph=''
      className={cn(
        'inline-flex min-w-0 items-center gap-1 align-middle text-tertiary-token',
        className
      )}
      {...props}
    >
      <svg
        aria-hidden='true'
        focusable='false'
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        className={cn('shrink-0', SIZE_CLASS[size])}
      >
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RING_R}
          fill='none'
          stroke='currentColor'
          strokeWidth={STROKE}
          opacity={0.35}
        />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RING_R}
          fill='none'
          stroke='currentColor'
          strokeWidth={STROKE}
          strokeLinecap='round'
          strokeDasharray={`${arcLength} ${circumference}`}
          transform={`rotate(-90 ${CENTER} ${CENTER})`}
        />
      </svg>
      {showFraction ? (
        <span className='text-2xs tabular-nums leading-none text-secondary-token'>
          {completed}/{total}
        </span>
      ) : null}
    </span>
  );
}
