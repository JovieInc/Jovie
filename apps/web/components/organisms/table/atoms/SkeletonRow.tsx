'use client';

import { useMemo } from 'react';
import { cn, layoutStability, presets } from '../table.styles';
import { PersonCellSkeleton } from './PersonCell';
import { SkeletonCell } from './SkeletonCell';

interface SkeletonRowProps {
  /**
   * Number of columns in the row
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
   * Height of the skeleton row
   * Should match actual row height to prevent layout shift
   * @default '52px'
   */
  readonly height?: string;

  /**
   * Row opacity, used to fade placeholder rows down the page.
   * @default 1
   */
  readonly opacity?: number;

  /**
   * Additional CSS classes
   */
  readonly className?: string;
}

/**
 * SkeletonRow - Loading skeleton for a table row
 *
 * CRITICAL: Fixed height prevents layout shift when data loads
 * Height must match the actual row height (default: 52px)
 */
export function SkeletonRow({
  columns,
  columnConfig,
  height = layoutStability.skeletonRowHeight,
  opacity,
  className,
}: Readonly<SkeletonRowProps>) {
  const columnKeys = useMemo(
    () => Array.from({ length: columns }, (_, i) => `skeleton-col-${i}`),
    [columns]
  );

  return (
    <tr
      className={cn(presets.tableRow, 'pointer-events-none', className)}
      style={{ height, opacity }}
    >
      {columnKeys.map((key, index) => {
        const config = columnConfig?.[index];
        return (
          <td key={key} className={cn(presets.tableCell, config?.className)}>
            {config?.variant === 'person' ? (
              <PersonCellSkeleton width={config.width} />
            ) : (
              <SkeletonCell
                width={config?.width}
                variant={config?.variant || 'text'}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
}
