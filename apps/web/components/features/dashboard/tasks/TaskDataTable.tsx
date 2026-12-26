'use client';
// @coverage-via apps/web/tests/unit/dashboard/TaskDataTable.test.tsx

import { useCallback } from 'react';
import {
  UnifiedTable,
  type UnifiedTableProps,
} from '@/components/organisms/table';
import type { RowData } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';

export const TASK_DATA_TABLE_CLASSNAME = 'text-app';

export const TASK_DATA_TABLE_CONTAINER_CLASSNAME =
  'h-full overflow-y-auto overflow-x-hidden pb-2 pt-0.5';

export const TASK_DATA_TABLE_ROW_CLASSNAME = 'group/row group/task-row';

export const TASK_DATA_TABLE_MULTILINE_CELL_CONTENT_CLASSNAME =
  '[--table-cell-content-height:max-content] h-auto max-h-none overflow-visible text-clip whitespace-normal leading-normal';

export type TaskDataTableProps<TData extends RowData> =
  UnifiedTableProps<TData>;

export function TaskDataTable<TData extends RowData>({
  className,
  containerClassName,
  enableVirtualization = false,
  getRowClassName,
  hideHeader = true,
  minWidth = '100%',
  rowMode = 'compact',
  skeletonRows = 8,
  ...props
}: Readonly<TaskDataTableProps<TData>>) {
  const singleColumn = props.columns.length === 1;
  const mergedRowClassName = useCallback(
    (row: TData, index: number) =>
      cn(TASK_DATA_TABLE_ROW_CLASSNAME, getRowClassName?.(row, index)),
    [getRowClassName]
  );

  return (
    <UnifiedTable<TData>
      columnSnap={!singleColumn}
      {...props}
      className={cn(
        TASK_DATA_TABLE_CLASSNAME,
        singleColumn && 'table-fixed',
        className
      )}
      containerClassName={cn(
        TASK_DATA_TABLE_CONTAINER_CLASSNAME,
        containerClassName
      )}
      enableVirtualization={enableVirtualization}
      getRowClassName={mergedRowClassName}
      hideHeader={hideHeader}
      minWidth={minWidth}
      rowMode={rowMode}
      skeletonRows={skeletonRows}
    />
  );
}
