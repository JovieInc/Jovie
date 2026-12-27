'use client';
// @coverage-via apps/web/tests/unit/app/surface-elevation-guardrails.test.ts

import { ExternalLink } from 'lucide-react';
import Image from 'next/image';
import { memo, useCallback, useMemo } from 'react';
import type { DspPresenceItem } from '@/app/app/(shell)/dashboard/presence/actions';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import {
  type ContextMenuItemType,
  convertContextMenuItems,
  UnifiedTable,
} from '@/components/organisms/table';
import {
  DspProviderIcon,
  PROVIDER_LABELS,
} from '@/features/dashboard/atoms/DspProviderIcon';
import { MatchStatusBadge } from '@/features/dashboard/atoms/MatchStatusBadge';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { isExternalDspImage } from '@/lib/utils/dsp-images';

// ============================================================================
// Props
// ============================================================================

interface DspPresenceTableProps {
  readonly getActions?: (item: DspPresenceItem) => ContextMenuItemType[];
  readonly items: DspPresenceItem[];
  readonly selectedMatchId: string | null;
  readonly onRowSelect: (item: DspPresenceItem) => void;
}

// ============================================================================
// Cell renderers (extracted to module scope + memoized for shell handoff churn)
// ============================================================================

const ArtistCell = memo(function ArtistCell({
  item,
}: Readonly<{ item: DspPresenceItem }>) {
  const label = PROVIDER_LABELS[item.providerId];
  return (
    <div className='flex items-center gap-2.5 min-w-0'>
      {item.externalArtistImageUrl ? (
        <div className='relative h-6 w-6 shrink-0 overflow-hidden rounded-full border border-subtle bg-surface-1'>
          <Image
            src={item.externalArtistImageUrl}
            alt={item.externalArtistName ?? label}
            fill
            sizes='24px'
            className='object-cover'
            unoptimized={isExternalDspImage(item.externalArtistImageUrl)}
          />
        </div>
      ) : (
        <div className='flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-subtle bg-surface-1'>
          <DspProviderIcon provider={item.providerId} size='sm' />
        </div>
      )}
      <span className='truncate whitespace-nowrap font-caption text-app text-primary-token'>
        {item.externalArtistName ?? 'Unknown Artist'}
      </span>
    </div>
  );
});

const StatusCell = memo(function StatusCell({
  item,
}: Readonly<{ item: DspPresenceItem }>) {
  const isManual = item.matchSource === 'manual';
  return isManual ? (
    <span className='text-2xs text-tertiary-token'>Manual</span>
  ) : (
    <MatchStatusBadge status={item.status} size='sm' />
  );
});

const LinkCell = memo(function LinkCell({
  item,
}: Readonly<{ item: DspPresenceItem }>) {
  const label = PROVIDER_LABELS[item.providerId];
  if (!item.externalArtistUrl) return null;
  return (
    <a
      href={item.externalArtistUrl}
      target='_blank'
      rel='noopener noreferrer'
      className='flex h-6 w-6 items-center justify-center rounded text-tertiary-token transition-colors duration-subtle ease-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-base'
      aria-label={`View on ${label}`}
      onClick={e => e.stopPropagation()}
    >
      <ExternalLink className='h-3.5 w-3.5' />
    </a>
  );
});

// ============================================================================
// Column definitions
// ============================================================================

const columnHelper = createColumnHelper<DspPresenceItem>();

const columns: ColumnDef<DspPresenceItem, unknown>[] = [
  columnHelper.accessor('externalArtistName', {
    id: 'artist',
    header: 'Artist',
    cell: info => <ArtistCell item={info.row.original} />,
    size: 9999,
    enableSorting: false,
    meta: { className: 'pl-4 pr-2' },
  }),
  columnHelper.accessor('status', {
    id: 'status',
    header: 'Status',
    cell: info => <StatusCell item={info.row.original} />,
    size: 120,
    enableSorting: false,
    meta: { className: 'px-2' },
  }),
  columnHelper.display({
    id: 'externalLink',
    header: '',
    cell: info => <LinkCell item={info.row.original} />,
    size: 44,
    enableSorting: false,
    meta: { className: 'pr-4 pl-2' },
  }),
] as ColumnDef<DspPresenceItem, unknown>[];

// ============================================================================
// Component (memoized for shell handoff stability)
// ============================================================================

export const DspPresenceTable = memo(function DspPresenceTable({
  items,
  selectedMatchId,
  onRowSelect,
  getActions,
}: DspPresenceTableProps) {
  const tableColumns = useMemo(
    () =>
      getActions
        ? [
            ...columns,
            columnHelper.display({
              id: 'actions',
              header: '',
              size: 40,
              enableSorting: false,
              cell: info => (
                <TableActionMenu
                  align='end'
                  items={convertContextMenuItems(getActions(info.row.original))}
                />
              ),
            }),
          ]
        : columns,
    [getActions]
  );
  const getRowId = useCallback((row: DspPresenceItem) => row.matchId, []);
  const getRowTestId = useCallback(
    (row: DspPresenceItem) => `presence-match-row-${row.providerId}`,
    []
  );

  // Hover, focus ring and selected state come from the shared table row,
  // like every other workspace table; no local row chrome.
  const isRowSelected = useCallback(
    (row: DspPresenceItem) => selectedMatchId === row.matchId,
    [selectedMatchId]
  );

  return (
    <UnifiedTable
      data={items}
      columns={tableColumns}
      getContextMenuItems={getActions}
      onRowClick={onRowSelect}
      getRowId={getRowId}
      getRowTestId={getRowTestId}
      isRowSelected={isRowSelected}
      hideHeader
      enableVirtualization={false}
      // 24px provider face on one line: the 40px compact mode.
      rowMode='compact'
      minWidth='720px'
      className='text-xs text-primary-token'
      containerClassName='h-full'
    />
  );
});
