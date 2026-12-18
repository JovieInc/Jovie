'use client';

import { type CSSProperties, useId } from 'react';
import { JovieMarkElectricArtwork } from '@/components/atoms/JovieMarkElectric';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';

export interface JovieMarkElectricProps {
  /**
   * Pixel size for both width and height. When omitted, the SVG fills its
   * container (use the optional `style` prop or a wrapper to size it).
   */
  readonly size?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly idSeed?: string;
  /**
   * Whether to animate the electric spark traveling around the perimeter.
   * Defaults to true; falls back to false when prefers-reduced-motion is set.
   * Pass false explicitly to render the static outline (used for reduced-motion
   * fallbacks that still need the same visual idiom).
   */
  readonly spark?: boolean;
  /**
   * Keep a dim electric trace visible after the one-shot entrance spark.
   * Used by the Start composer, where the mark remains ambient until the
   * first message instead of resolving to an entirely monochrome outline.
   */
  readonly settledSpark?: boolean;
}

/**
 * The Jovie mark with its electric spark. This owner reads the reduced-motion
 * preference and mints a hydration-stable id; `atoms/JovieMarkElectric` holds
 * the hook-free artwork.
 */
export function JovieMarkElectric({
  size,
  className,
  style,
  idSeed,
  spark = true,
  settledSpark = false,
}: JovieMarkElectricProps) {
  const reactId = useId();
  const safeId = (idSeed ?? reactId).replace(/[^a-zA-Z0-9_-]/g, '');
  const prefersReducedMotion = useReducedMotion();
  const showSpark = spark && !prefersReducedMotion;

  return (
    <JovieMarkElectricArtwork
      size={size}
      className={className}
      style={style}
      safeId={safeId}
      showSpark={showSpark}
      settledSpark={settledSpark}
    />
  );
}
