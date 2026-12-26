'use client';

import * as React from 'react';

import { cn } from '../lib/utils';

type RoundedVariant = 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Border radius variant
   * @default 'sm'
   */
  readonly rounded?: RoundedVariant;
  /**
   * Height utility (Tailwind class such as 'h-4' or 'min-h-28'). A skeleton
   * exists to take a shape, so its height is a prop, like LoadingSkeleton's,
   * not a call-site className restyle. Width and placement stay in className.
   */
  readonly height?: string;
  /**
   * When true, applies the canonical shimmer animation and loading state attrs.
   * @default true
   */
  readonly shimmer?: boolean;
}

const roundedClasses: Record<RoundedVariant, string> = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  full: 'rounded-full',
};

const RESERVED_GEOMETRY_UTILITY_PATTERN =
  /^(?:(?:min-|max-)?[hw]-|size-|aspect-|basis-).+$/;

function withoutReservedGeometry(className: string | undefined): string {
  if (!className) return '';

  return className
    .split(/\s+/)
    .filter(Boolean)
    .filter(token => {
      const utility = token.split(':').at(-1)?.replace(/^!|!$/g, '');
      return !utility || !RESERVED_GEOMETRY_UTILITY_PATTERN.test(utility);
    })
    .join(' ');
}

// Check once on mount, including transforms supplied by a stylesheet.
// A transformed ancestor turns a fixed background into a local one.
function checkViewport(node: HTMLDivElement | null) {
  if (!node) return;
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (
      [
        style.transform,
        style.translate,
        style.rotate,
        style.scale,
        style.perspective,
      ].some(value => value && value !== 'none')
    ) {
      node.setAttribute('data-local-background', '');
      return;
    }
  }
  node.removeAttribute('data-local-background');
}

/**
 * Base skeleton component sharing the viewport light with other loading shapes.
 * Uses the `.skeleton` CSS class defined in globals.css for the animation.
 * Respects `prefers-reduced-motion` automatically.
 *
 * @example
 * ```tsx
 * // Simple skeleton with width/height
 * <Skeleton className="h-4 w-full" />
 *
 * // Avatar skeleton
 * <Skeleton className="h-10 w-10" rounded="full" />
 *
 * // Card skeleton
 * <Skeleton className="h-32 w-full" rounded="lg" />
 * ```
 */
export function Skeleton({
  className,
  rounded = 'sm',
  height,
  shimmer = true,
  ...props
}: SkeletonProps) {
  return (
    <div
      ref={shimmer ? checkViewport : undefined}
      {...props}
      className={cn(
        shimmer && 'skeleton motion-reduce:animate-none motion-reduce:bg-none',
        !shimmer && 'bg-surface-1 motion-reduce:animate-none',
        roundedClasses[rounded],
        height,
        className
      )}
      data-state={shimmer ? 'shimmer' : 'static'}
      data-slot='skeleton'
      aria-hidden='true'
    />
  );
}

export interface LoadingSkeletonProps {
  readonly className?: string;
  /**
   * Number of skeleton lines to render
   * @default 1
   */
  readonly lines?: number;
  /**
   * Height class (Tailwind utility like 'h-4', 'h-8')
   * @default 'h-4'
   */
  readonly height?: string;
  /**
   * Width class (Tailwind utility like 'w-full', 'w-1/2')
   * @default 'w-full'
   */
  readonly width?: string;
  /**
   * Border radius variant
   * @default 'sm'
   */
  readonly rounded?: RoundedVariant;
  /** Accessible text announced while the placeholder is busy. */
  readonly label?: string;
  /** Whether this placeholder owns the loading announcement. */
  readonly announce?: boolean;
}

/**
 * Configurable skeleton with support for multiple lines.
 * Last line renders at 75% width for natural text appearance.
 *
 * @example
 * ```tsx
 * // Single line skeleton
 * <LoadingSkeleton height="h-4" width="w-48" />
 *
 * // Multi-line text skeleton
 * <LoadingSkeleton lines={3} height="h-4" />
 *
 * // Button skeleton
 * <LoadingSkeleton height="h-10" width="w-32" rounded="md" />
 * ```
 */
export function LoadingSkeleton({
  className,
  lines = 1,
  height = 'h-4',
  width = 'w-full',
  rounded = 'sm',
  label = 'Loading content',
  announce = true,
}: LoadingSkeletonProps) {
  const normalizedLines = Number.isFinite(lines)
    ? Math.max(1, Math.floor(lines))
    : 1;
  const accessibleLabel =
    typeof label === 'string' && label.trim()
      ? label.trim()
      : 'Loading content';
  const nonGeometryClassName = withoutReservedGeometry(className);

  // Generate stable keys for multi-line skeletons.
  const lineKeys = React.useMemo(
    () =>
      Array.from({ length: normalizedLines }, (_, i) => `skeleton-line-${i}`),
    [normalizedLines]
  );
  const ownerAttributes = announce
    ? {
        role: 'status' as const,
        'aria-busy': 'true' as const,
        'aria-live': 'polite' as const,
        'aria-atomic': 'true' as const,
        'aria-label': accessibleLabel,
      }
    : {};

  return (
    <div
      {...ownerAttributes}
      className={normalizedLines === 1 ? 'w-full' : 'space-y-2'}
      data-lines={normalizedLines}
      data-height={height}
      data-width={width}
      data-rounded={rounded}
      data-slot='loading-skeleton'
    >
      {lineKeys.map((key, index) => (
        <Skeleton
          key={key}
          className={cn(
            nonGeometryClassName,
            height,
            normalizedLines > 1 && index === normalizedLines - 1
              ? 'w-3/4'
              : width
          )}
          rounded={rounded}
        />
      ))}
    </div>
  );
}
