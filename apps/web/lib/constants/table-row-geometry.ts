const COMPACT_TABLE_ROW = { rowHeight: 40, contentHeight: 32 } as const;

// Two lines in a phone list. This is not a selectable table density.
export const PHONE_LIST_ROW = { rowHeight: 48, contentHeight: 40 } as const;

export const TABLE_CANONICAL_ROW_MODE = 'compact' as const;

export const TABLE_ROW_MODES = {
  dense: COMPACT_TABLE_ROW,
  compact: COMPACT_TABLE_ROW,
  list: COMPACT_TABLE_ROW,
} as const;

export type TableRowMode = keyof typeof TABLE_ROW_MODES;

export function resolveTableRowHeightPx(
  _rowMode?: TableRowMode,
  _rowHeight?: number
): number {
  return COMPACT_TABLE_ROW.rowHeight;
}
