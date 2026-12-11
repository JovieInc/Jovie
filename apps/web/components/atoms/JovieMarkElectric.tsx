'use client';

import type { CSSProperties } from 'react';
import {
  JOVIE_ICON_PATH,
  JOVIE_ICON_VIEW_BOX,
} from '@/components/atoms/jovie-icon-path';
import { cn } from '@/lib/utils';

interface JovieMarkElectricArtworkProps {
  /**
   * Pixel size for both width and height. When omitted, the SVG fills its
   * container (use the optional `style` prop or a wrapper to size it).
   */
  readonly size?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
  /**
   * Stable suffix for the SVG filter, style and keyframe ids. The stateful
   * owner supplies a per-instance value; two instances that share one are
   * visually identical because the filter and keyframes are identical too.
   */
  readonly safeId?: string;
  /** Render the travelling electric spark. */
  readonly showSpark?: boolean;
  /** Keep a dim electric trace visible without the entrance spark. */
  readonly settledSpark?: boolean;
}

const ASPECT_RATIO = 1;
const DEFAULT_SAFE_ID = 'jovie-mark';

/**
 * The hook-free Jovie mark artwork: the canonical outline, the dim electric
 * trace and the entrance spark. State (reduced motion, per-instance ids) is
 * owned by `molecules/JovieMarkElectric`; this primitive renders exactly the
 * props it is given so it stays usable in static markup and SSR.
 */
export function JovieMarkElectricArtwork({
  size,
  className,
  style,
  safeId = DEFAULT_SAFE_ID,
  showSpark = true,
  settledSpark = false,
}: JovieMarkElectricArtworkProps) {
  const filterId = `jve-filter-${safeId}`;
  const styleId = `jve-style-${safeId}`;
  const sparkAnimationName = `jve-pulse-${safeId}`;
  const sparkDuration = 'calc(var(--ds-motion-cinematic-duration) * 3.5)';
  const sparkDelay = 'calc(var(--ds-motion-subtle-duration) * 1.6)';

  return (
    <span
      aria-hidden='true'
      className={cn('inline-block', className)}
      style={{ lineHeight: 0, ...style }}
    >
      {showSpark && (
        <style id={styleId}>{`
          @keyframes ${sparkAnimationName} {
            0%   { stroke-dashoffset: 45;    opacity: 0; }
            12%  { stroke-dashoffset: -110;  opacity: 0.42; }
            42%  { stroke-dashoffset: -500;  opacity: 0.72; }
            76%  { stroke-dashoffset: -820;  opacity: 0.34; }
            100% { stroke-dashoffset: -1000; opacity: 0; }
          }
        `}</style>
      )}
      <svg
        width={size ?? '100%'}
        height={size === undefined ? '100%' : size * ASPECT_RATIO}
        viewBox={JOVIE_ICON_VIEW_BOX}
        shapeRendering='geometricPrecision'
        style={{ display: 'block' }}
        aria-hidden='true'
      >
        <defs>
          <filter id={filterId} x='-30%' y='-30%' width='160%' height='160%'>
            <feGaussianBlur stdDeviation='4.5' />
          </filter>
        </defs>
        <path
          d={JOVIE_ICON_PATH}
          fill='none'
          stroke='currentColor'
          strokeOpacity={0.065}
          strokeWidth='1.15'
        />
        {settledSpark && (
          <path
            data-testid='jovie-mark-electric-settled-trace'
            pathLength='1000'
            d={JOVIE_ICON_PATH}
            fill='none'
            stroke='var(--color-accent)'
            strokeOpacity={0.46}
            strokeWidth='2.2'
            strokeDasharray='62 938'
            strokeDashoffset='-580'
            strokeLinecap='round'
          />
        )}
        {showSpark && (
          <>
            <path
              pathLength='1000'
              d={JOVIE_ICON_PATH}
              fill='none'
              stroke='var(--color-accent)'
              strokeOpacity={0.82}
              strokeWidth='3.2'
              strokeDasharray='86 914'
              strokeLinecap='round'
              filter={`url(#${filterId})`}
              style={{
                animationName: sparkAnimationName,
                animationDuration: sparkDuration,
                animationTimingFunction: 'var(--ds-motion-subtle-easing)',
                animationIterationCount: 1,
                animationFillMode: 'both',
                animationDelay: sparkDelay,
              }}
            />
            <path
              pathLength='1000'
              d={JOVIE_ICON_PATH}
              fill='none'
              stroke='currentColor'
              strokeOpacity={0.88}
              strokeWidth='1.05'
              strokeDasharray='34 966'
              strokeLinecap='round'
              style={{
                animationName: sparkAnimationName,
                animationDuration: sparkDuration,
                animationTimingFunction: 'var(--ds-motion-subtle-easing)',
                animationIterationCount: 1,
                animationFillMode: 'both',
                animationDelay: sparkDelay,
              }}
            />
          </>
        )}
      </svg>
    </span>
  );
}
