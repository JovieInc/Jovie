'use client';

import { useMemo } from 'react';
import { SkeletonRow } from '../atoms/SkeletonRow';

interface LoadingTableBodyProps {
  /**
   * Number of skeleton rows to render
   * Should match the page size to prevent layout shift
   */
  readonly rows: number;

  /**
   * Number of columns in each row
   */
  readonly columns: number;

  /**
   * Column configuration for skeleton cells
   */
  readonly columnConfig?: Array<{
    readonly width?: string;
    readonly className?: string;
    readonly variant?:
      | 'text'
      | 'avatar'
      | 'badge'
      | 'button'
      | 'release'
      | 'meta'
      | 'person';
  }>;

  /**
   * Height of each skeleton row
   * @default '52px'
   */
  readonly rowHeight?: string;
}

const FADE_ROWS = 10;
const MIN_ROW_OPACITY = 0.08;

/**
 * Rows fade down the page so the placeholder reads as the top of the list
 * arriving, not as a full grid of grey bars. Geometry never changes, so the
 * loaded rows land in the same places.
 */
export function loadingRowOpacity(index: number): number {
  const step = (1 - MIN_ROW_OPACITY) / FADE_ROWS;
  return Math.max(MIN_ROW_OPACITY, Number((1 - index * step).toFixed(3)));
}

/**
 * LoadingTableBody - Skeleton table body with N rows
 *
 * CRITICAL: Renders exact number of skeleton rows matching page size
 * to prevent layout shift when data loads
 *
 * Example:
 * ```tsx
 * <LoadingTableBody
 *   rows={20}
 *   columns={6}
 *   columnConfig={[
 *     { width: '56px', variant: 'text' }, // Checkbox
 *     { width: '320px', variant: 'avatar' }, // Avatar + name
 *     { width: '160px', variant: 'text' },
 *     { width: '160px', variant: 'badge' },
 *     { width: '160px', variant: 'text' },
 *     { width: '140px', variant: 'button' }, // Actions
 *   ]}
 * />
 * ```
 */
export function LoadingTableBody({
  rows,
  columns,
  columnConfig,
  rowHeight,
}: Readonly<LoadingTableBodyProps>) {
  const rowKeys = useMemo(
    () => Array.from({ length: rows }, (_, i) => `loading-row-${i}`),
    [rows]
  );

  return (
    <tbody>
      {rowKeys.map((key, index) => (
        <SkeletonRow
          key={key}
          columns={columns}
          columnConfig={columnConfig}
          height={rowHeight}
          opacity={loadingRowOpacity(index)}
        />
      ))}
    </tbody>
  );
}
