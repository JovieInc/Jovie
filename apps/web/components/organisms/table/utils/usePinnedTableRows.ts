'use client';

// @coverage-via apps/web/components/organisms/table/organisms/UnifiedTable.test.tsx

import { useMemo } from 'react';

// Preserve sorted order for all other rows and never reinsert a filtered row.
export function usePinnedTableRows<TRow extends { id: string }>(
  rows: TRow[],
  pinnedRowId?: string
): TRow[] {
  return useMemo(() => {
    if (!pinnedRowId) return rows;
    const index = rows.findIndex(row => row.id === pinnedRowId);
    if (index <= 0) return rows;
    return [rows[index], ...rows.slice(0, index), ...rows.slice(index + 1)];
  }, [pinnedRowId, rows]);
}
