'use client';

import { AlertTriangle, ListFilter } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { toast } from '@/components/feedback';
import { PageShell } from '@/components/organisms/PageShell';
import { TableEmptyState } from '@/components/organisms/table';
import {
  type ClientListAction,
  getListErrorMessage,
  useOvieListActionsMutation,
  useOvieSmartViewQuery,
} from '@/lib/queries/useOvieListsQuery';
import { OvieListMembersTable } from './OvieListMembersTable';
import type { OvieListMemberRow } from './ovie-list-member-rows';

/**
 * /app/ov/lists/views/[viewId]: saved filter across lists on the shared grid.
 */
export function OvieSmartViewWorkspace({
  viewId,
}: {
  readonly viewId: string;
}) {
  const query = useOvieSmartViewQuery(viewId);
  const actions = useOvieListActionsMutation();
  const detail = query.data;

  const creatorsById = useMemo(
    () => new Map((detail?.creators ?? []).map(c => [c.id, c])),
    [detail?.creators]
  );

  const run = useCallback(
    (listId: string, batch: readonly ClientListAction[]) =>
      actions.mutate(
        { listId, actions: batch },
        { onError: error => toast.error(getListErrorMessage(error)) }
      ),
    [actions]
  );

  const rows = useMemo((): OvieListMemberRow[] => {
    if (!detail) return [];
    return detail.rows.map(({ listId, listName, member }) => ({
      rowKey: `${listId}:${member.creatorId}`,
      listId,
      listName,
      member,
      creator: creatorsById.get(member.creatorId),
    }));
  }, [creatorsById, detail]);

  if (query.isPending) {
    return (
      <PageShell frame='none' contentPadding='none' surfaceMode='table'>
        <OvieListMembersTable
          rows={[]}
          busy={false}
          isLoading
          onRunActions={() => undefined}
          emptyState={null}
          showListNameColumn
        />
      </PageShell>
    );
  }

  if (!detail) {
    return (
      <PageShell frame='none' contentPadding='none' surfaceMode='table'>
        <TableEmptyState
          icon={<AlertTriangle className='h-5 w-5' aria-hidden='true' />}
          heading='View unavailable'
          description='This smart view could not load.'
          variant='error'
          action={{ label: 'Retry', onClick: () => void query.refetch() }}
        />
      </PageShell>
    );
  }

  if (detail.rows.length === 0) {
    return (
      <PageShell frame='none' contentPadding='none' surfaceMode='table'>
        <TableEmptyState
          icon={<ListFilter className='h-5 w-5' aria-hidden='true' />}
          heading={`Nothing in ${detail.view.name}`}
          description='This view hides itself in the sidebar until a creator matches it.'
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      frame='none'
      contentPadding='none'
      surfaceMode='table'
      data-testid='ovie-smart-view-page'
      contentClassName='min-h-0'
    >
      <OvieListMembersTable
        rows={rows}
        busy={actions.isPending}
        showListNameColumn
        enableRemove={false}
        onRunActions={run}
        emptyState={
          <TableEmptyState
            icon={<ListFilter className='h-5 w-5' aria-hidden='true' />}
            heading='No creators match your search'
          />
        }
      />
    </PageShell>
  );
}
