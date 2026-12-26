'use client';

import { td as MotionTableCell } from 'motion/react-m';
import React, { memo, useCallback, useContext, useEffect, useRef } from 'react';
// @coverage-via apps/web/tests/unit/organisms/table/VirtualizedTableRow.test.tsx
import type { Row, RowData } from '@/lib/tanstack-table';
import { flexRender } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';
import '../table.types';
import { TABLE_CELL_CONTENT_CLASSNAME } from '../atoms/TableCell';
import { ColumnSnapReducedMotionContext } from '../ColumnSnapMotion';
import { usePrimaryColumnCompacts } from '../column-priority-context';
import { columnSnapTransition } from '../column-snap';
import { presets, rowState, tableAlignment } from '../table.styles';
import { isTableRowEventTarget } from '../utils/tableKeyMap';

/**
 * Props that VirtualizedTableRow manages internally.
 * These are omitted from the spread so parent wrappers (e.g. Radix asChild)
 * cannot accidentally override row behaviour.
 */
type ManagedTrProps =
  | 'onClick'
  | 'onKeyDown'
  | 'onFocus'
  | 'onMouseEnter'
  | 'style'
  | 'className'
  | 'tabIndex';

export interface VirtualizedTableRowProps<TData extends RowData> {
  readonly row: Row<TData>;
  /** TanStack rows retain identity when visibility changes; cells must invalidate memoization. */
  readonly visibleCells?: ReturnType<Row<TData>['getVisibleCells']>;
  readonly rowIndex: number;
  readonly rowRefsMap: Map<number, HTMLTableRowElement>;
  readonly shouldEnableKeyboardNav: boolean;
  readonly shouldVirtualize: boolean;
  /** Roving-tabindex owner. A boolean keeps j/k from re-rendering every row. */
  readonly isFocused: boolean;
  /** Consumer-owned selected state, composed with TanStack selection. */
  readonly isSelected?: boolean;
  readonly onRowClick?: (row: TData) => void;
  readonly onRowContextMenu?: (row: TData, event: React.MouseEvent) => void;
  readonly onKeyDown: (
    event: React.KeyboardEvent,
    rowIndex: number,
    rowData: TData
  ) => void;
  readonly onFocusChange: (index: number) => void;
  readonly getRowClassName?: (row: TData, index: number) => string;
  readonly getRowTestId?: (row: TData, index: number) => string | undefined;
  readonly measureElement?: (el: HTMLTableRowElement | null) => void;
  /**
   * Called when the row is shift-clicked.
   * The parent is responsible for computing the range and updating selection.
   * @param rowIndex - The index of the clicked row
   * @param rowData  - The data of the clicked row
   */
  readonly onRowShiftClick?: (rowIndex: number, rowData: TData) => void;
  /**
   * Layout-snap cells when columns appear or disappear.
   * UnifiedTable turns this on unless the table opts out or motion is reduced.
   * @default false
   */
  readonly columnSnap?: boolean;
  /** Index among currently rendered rows. Stagger is capped in columnSnapTransition. */
  readonly columnSnapOrder?: number;
}

/**
 * VirtualizedTableRow - Memoized row component for virtualized tables
 *
 * Features:
 * - Memoization to prevent unnecessary re-renders
 * - Virtualization support (in-flow rows between spacer rows)
 * - Keyboard navigation support
 * - Context menu support
 * - Dynamic row measurement for variable heights
 * - Shift+click range selection support
 *
 * This component is used internally by UnifiedTable and VirtualizedTableBody
 * to render individual table rows with optimal performance.
 */
function VirtualizedTableRowComponent<TData extends RowData>({
  row,
  visibleCells = row.getVisibleCells(),
  rowIndex,
  rowRefsMap,
  shouldEnableKeyboardNav,
  shouldVirtualize,
  isFocused,
  isSelected = false,
  onRowClick,
  onRowContextMenu,
  onKeyDown,
  onFocusChange,
  getRowClassName,
  getRowTestId,
  measureElement,
  onRowShiftClick,
  columnSnap = false,
  columnSnapOrder = 0,
  ...htmlProps
}: VirtualizedTableRowProps<TData> &
  Omit<React.ComponentPropsWithoutRef<'tr'>, ManagedTrProps>) {
  const reducedMotion = useContext(ColumnSnapReducedMotionContext);
  const rowData = row.original as TData;
  // Radix marks the trigger open for both context clicks and touch holds.
  const menuOpen =
    'data-state' in htmlProps && htmlProps['data-state'] === 'open';
  const isRowSelected =
    menuOpen || (row.getIsSelected?.() ?? false) || isSelected;
  const { primaryId, node: compactNode } = usePrimaryColumnCompacts(rowData);

  // Keep a ref to the forwarded onContextMenu so we can compose it without
  // breaking memoisation of handleContextMenu.
  const forwardedContextMenuRef = useRef(htmlProps.onContextMenu);
  useEffect(() => {
    forwardedContextMenuRef.current = htmlProps.onContextMenu;
  });

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLTableRowElement>) => {
      if (
        menuOpen ||
        e.defaultPrevented ||
        !isTableRowEventTarget(e.target, e.currentTarget)
      )
        return;
      if (e.shiftKey && onRowShiftClick) {
        e.preventDefault();
        onRowShiftClick(rowIndex, rowData);
      } else {
        onRowClick?.(rowData);
      }
    },
    [menuOpen, onRowClick, onRowShiftClick, rowData, rowIndex]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTableRowElement>) => {
      if (
        e.defaultPrevented ||
        !isTableRowEventTarget(e.target, e.currentTarget)
      )
        return;
      onKeyDown(e, rowIndex, rowData);
    },
    [onKeyDown, rowIndex, rowData]
  );

  const handleFocusChange = useCallback(
    (event: React.FocusEvent<HTMLTableRowElement>) => {
      if (
        shouldEnableKeyboardNav &&
        event.currentTarget.matches(':focus-visible')
      ) {
        onFocusChange(rowIndex);
      }
    },
    [shouldEnableKeyboardNav, onFocusChange, rowIndex]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLTableRowElement>) => {
      e.currentTarget.focus({ preventScroll: true });
      onFocusChange(rowIndex);
      onRowContextMenu?.(rowData, e);
      // Forward to parent handler (e.g. Radix ContextMenu.Trigger via asChild)
      forwardedContextMenuRef.current?.(e);
    },
    [rowData, onFocusChange, rowIndex, onRowContextMenu]
  );

  const handleRef = useCallback(
    (el: HTMLTableRowElement | null) => {
      if (el) {
        rowRefsMap.set(rowIndex, el);
      } else {
        rowRefsMap.delete(rowIndex);
      }
      if (shouldVirtualize && el && measureElement) {
        measureElement(el);
      }
    },
    [rowRefsMap, rowIndex, shouldVirtualize, measureElement]
  );

  return (
    <tr
      {...htmlProps}
      key={row.id}
      ref={handleRef}
      data-index={rowIndex}
      data-testid={getRowTestId?.(rowData, rowIndex)}
      tabIndex={shouldEnableKeyboardNav && isFocused ? 0 : -1}
      aria-selected={isRowSelected || htmlProps['aria-selected']}
      className={cn(
        presets.tableRow,
        onRowClick && 'cursor-pointer',
        shouldEnableKeyboardNav && rowState.focusVisible,
        isRowSelected && rowState.selected,
        getRowClassName?.(rowData, rowIndex)
      )}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onFocus={handleFocusChange}
      onContextMenu={handleContextMenu}
    >
      {visibleCells.map(cell => {
        const meta = cell.column.columnDef.meta;
        const metaClassName = meta?.className;
        const align = meta?.align ?? 'left';
        const showCompacts =
          compactNode != null && cell.column.id === primaryId;
        const cellClassName = cn(
          presets.tableCell,
          tableAlignment.text[align],
          meta?.actionVisibility === 'contextual' &&
            'system-b-table-contextual-action-cell',
          metaClassName
        );
        const cellStyle = {
          width:
            (visibleCells.length === 1 && cell.column.getSize() >= 9999) ||
            cell.column.getSize() === 150
              ? undefined
              : cell.column.getSize(),
        };
        const cellContent = (
          <div
            className={cn(
              TABLE_CELL_CONTENT_CLASSNAME,
              meta?.cellContentClassName,
              showCompacts && 'flex items-center gap-2'
            )}
            data-table-cell-content='stable'
          >
            {showCompacts ? (
              <div className='min-w-0 flex-1 overflow-hidden'>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </div>
            ) : (
              flexRender(cell.column.columnDef.cell, cell.getContext())
            )}
            {showCompacts ? compactNode : null}
          </div>
        );
        if (columnSnap) {
          return (
            <MotionTableCell
              key={cell.id}
              layout={!reducedMotion}
              transition={
                reducedMotion
                  ? undefined
                  : columnSnapTransition(columnSnapOrder)
              }
              data-column-snap={reducedMotion ? undefined : 'on'}
              data-column-snap-order={
                reducedMotion ? undefined : columnSnapOrder
              }
              className={cellClassName}
              style={cellStyle}
            >
              {cellContent}
            </MotionTableCell>
          );
        }
        return (
          <td key={cell.id} className={cellClassName} style={cellStyle}>
            {cellContent}
          </td>
        );
      })}
    </tr>
  );
}

// Export the memoized component with proper generic typing
export const VirtualizedTableRow = memo(VirtualizedTableRowComponent) as <
  TData extends RowData,
>(
  props: VirtualizedTableRowProps<TData> &
    Omit<React.ComponentPropsWithoutRef<'tr'>, ManagedTrProps>
) => React.ReactElement;
