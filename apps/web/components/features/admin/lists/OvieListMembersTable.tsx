'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  PAGE_TOOLBAR_END_GROUP_CLASS,
  rowState,
  TableSearchBar,
  UnifiedTableSkeleton,
} from '@/components/organisms/table';
import { AdminDataTable } from '@/features/admin/table/AdminDataTable';
import { AdminTableSubheader } from '@/features/admin/table/AdminTableHeader';
import { AdminTableShell } from '@/features/admin/table/AdminTableShell';
import { useAdminTableKeyboardNavigation } from '@/features/admin/table/useAdminTableKeyboardNavigation';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import type { ClientListAction } from '@/lib/queries/useOvieListsQuery';
import { cn } from '@/lib/utils';
import { OvieListCreatorDetailRail } from './OvieListCreatorDetailRail';
import { OVIE_LIST_SEARCH_PRIMARY_FOCUS_PROPS } from './ovie-list-focus';
import {
  type OvieListMemberRow,
  ovieListMemberFilterFn,
} from './ovie-list-member-rows';
import {
  createOvieListTableColumns,
  type OvieListTableHandlers,
} from './ovie-list-table-columns';

export function OvieListMembersTable({
  rows,
  busy,
  isLoading,
  onRunActions,
  emptyState,
  toolbarStart,
  showListNameColumn = false,
  enableRemove = true,
  testId = 'ovie-list-members-table',
  searchDebounceMs = 300,
}: {
  readonly rows: readonly OvieListMemberRow[];
  readonly busy: boolean;
  readonly isLoading?: boolean;
  readonly onRunActions: (
    listId: string,
    actions: readonly ClientListAction[]
  ) => void;
  readonly emptyState: React.ReactNode;
  readonly toolbarStart?: React.ReactNode;
  readonly showListNameColumn?: boolean;
  readonly enableRemove?: boolean;
  readonly testId?: string;
  readonly searchDebounceMs?: number;
}) {
  const [memberFilter, setMemberFilter] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected =
    rows.find(row => row.rowKey === selectedKey) ??
    rows.find(row => row.member.creatorId === selectedKey) ??
    null;

  const { handleKeyDown } = useAdminTableKeyboardNavigation({
    items: [...rows],
    selectedId: selected?.rowKey ?? null,
    onSelect: setSelectedKey,
    onToggleSidebar: () =>
      setSelectedKey(current => (current ? null : (rows[0]?.rowKey ?? null))),
    onCloseSidebar: () => setSelectedKey(null),
    isSidebarOpen: selected !== null,
    getId: row => row.rowKey,
  });

  const handlers = useMemo<OvieListTableHandlers>(
    () => ({
      busy,
      onRate: (row, rating) =>
        onRunActions(row.listId, [
          { type: 'rate', creatorId: row.member.creatorId, rating },
        ]),
      onFavorite: (row, favorite) =>
        onRunActions(row.listId, [
          { type: 'favorite', creatorId: row.member.creatorId, favorite },
        ]),
      onRemove: enableRemove
        ? row =>
            onRunActions(row.listId, [
              { type: 'remove', creatorId: row.member.creatorId },
            ])
        : undefined,
      onAccept: row =>
        onRunActions(row.listId, [
          { type: 'accept_suggestion', creatorId: row.member.creatorId },
        ]),
      onReject: row =>
        onRunActions(row.listId, [
          { type: 'reject_suggestion', creatorId: row.member.creatorId },
        ]),
    }),
    [busy, enableRemove, onRunActions]
  );

  const columns = useMemo(
    () =>
      createOvieListTableColumns(handlers, {
        showListName: showListNameColumn,
      }),
    [handlers, showListNameColumn]
  );

  const getRowClassName = useCallback(
    (row: OvieListMemberRow) =>
      row.rowKey === selected?.rowKey
        ? cn('group cursor-pointer', rowState.selected)
        : cn('group cursor-pointer', rowState.hover),
    [selected?.rowKey]
  );

  const rail = useMemo(
    () => (
      <OvieListCreatorDetailRail
        creator={selected?.creator}
        member={selected?.member ?? null}
        busy={busy}
        onClose={() => setSelectedKey(null)}
        onRate={rating =>
          selected &&
          onRunActions(selected.listId, [
            { type: 'rate', creatorId: selected.member.creatorId, rating },
          ])
        }
        onFavorite={favorite =>
          selected &&
          onRunActions(selected.listId, [
            {
              type: 'favorite',
              creatorId: selected.member.creatorId,
              favorite,
            },
          ])
        }
        onRemove={
          selected && enableRemove
            ? () =>
                onRunActions(selected.listId, [
                  { type: 'remove', creatorId: selected.member.creatorId },
                ])
            : undefined
        }
      />
    ),
    [busy, enableRemove, onRunActions, selected]
  );
  useRegisterRightPanel(selected ? rail : null);

  if (isLoading) {
    return (
      <div
        data-testid={testId}
        role='status'
        aria-busy='true'
        aria-label='Loading List'
      >
        <UnifiedTableSkeleton
          columns={columns}
          skeletonRows={8}
          rowMode='dense'
          containerClassName='min-h-48'
        />
      </div>
    );
  }

  return (
    <AdminTableShell
      testId={testId}
      className='rounded-none border-0'
      scrollContainerProps={{ tabIndex: 0, onKeyDown: handleKeyDown }}
      toolbar={
        <AdminTableSubheader
          start={toolbarStart}
          end={
            <div className={PAGE_TOOLBAR_END_GROUP_CLASS}>
              <TableSearchBar
                value={memberFilter}
                onChange={setMemberFilter}
                placeholder='Search this list'
                className='w-48'
                debounceMs={searchDebounceMs}
                inputProps={OVIE_LIST_SEARCH_PRIMARY_FOCUS_PROPS}
              />
            </div>
          }
        />
      }
    >
      {() => (
        <AdminDataTable
          rowMode='dense'
          data={[...rows]}
          columns={columns}
          globalFilter={memberFilter}
          enableFiltering
          globalFilterFn={ovieListMemberFilterFn}
          getRowId={row => row.rowKey}
          getRowClassName={getRowClassName}
          isRowSelected={row => row.rowKey === selected?.rowKey}
          onRowClick={row =>
            setSelectedKey(previous =>
              previous === row.rowKey ? null : row.rowKey
            )
          }
          enableKeyboardNavigation={false}
          enableVirtualization={rows.length > 40}
          emptyState={emptyState}
        />
      )}
    </AdminTableShell>
  );
}
