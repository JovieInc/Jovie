'use client';

import { createContext, useContext } from 'react';
import { EmptyCell } from '@/components/atoms/EmptyCell';
import { StatusCell } from '@/components/organisms/table/cells/StatusCell';
import { TABLE_CANONICAL_ROW_MODE } from '@/components/organisms/table/table.styles';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import type { LinkRow } from './links-model';

/**
 * Links workspace columns on the shared UnifiedTable. Row height, hover,
 * focus, selection and header alignment come from the shared row; columns
 * only own content, width and numeric alignment.
 */

export const LINKS_ROW_MODE = TABLE_CANONICAL_ROW_MODE;

const STATUS_LABELS: Record<LinkRow['status'], string> = {
  active: 'Active',
  draft: 'Draft',
  scheduled: 'Scheduled',
  archived: 'Archived',
};

const STATUS_TONES: Record<
  LinkRow['status'],
  'positive' | 'attention' | 'neutral'
> = {
  active: 'positive',
  draft: 'neutral',
  scheduled: 'attention',
  archived: 'neutral',
};

export function LinkStatusBadge({
  status,
}: {
  readonly status: LinkRow['status'];
}) {
  return (
    <StatusCell tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</StatusCell>
  );
}

export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//u, '');
}

function TruncatedText({
  value,
  title,
  tone = 'primary',
}: {
  readonly value: string;
  readonly title?: string;
  readonly tone?: 'primary' | 'secondary';
}) {
  return (
    <span
      className={
        tone === 'secondary'
          ? 'block min-w-0 truncate text-secondary-token'
          : 'block min-w-0 truncate'
      }
      title={title ?? value}
    >
      {value}
    </span>
  );
}

const columnHelper = createColumnHelper<LinkRow>();

export const OpenLinkInspectorContext = createContext<
  ((rowId: string) => void) | null
>(null);

function LinkInspectorButton({
  rowId,
  url,
}: {
  readonly rowId: string;
  readonly url: string;
}) {
  const openInspector = useContext(OpenLinkInspectorContext);
  return (
    <button
      type='button'
      className='block w-full min-w-0 truncate rounded-sm text-left text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus'
      title={url}
      onClick={() => openInspector?.(rowId)}
    >
      {stripProtocol(url)}
    </button>
  );
}

export const LINKS_COLUMNS: ColumnDef<LinkRow, unknown>[] = [
  columnHelper.accessor('title', {
    id: 'entity',
    header: 'Entity',
    size: 220,
    minSize: 160,
    cell: ({ getValue }) => <TruncatedText value={getValue()} />,
  }),
  columnHelper.accessor('type', {
    id: 'type',
    header: 'Type',
    size: 110,
    minSize: 96,
    cell: ({ getValue }) => (
      <TruncatedText value={getValue()} tone='secondary' />
    ),
  }),
  columnHelper.accessor('status', {
    id: 'status',
    header: 'Status',
    size: 110,
    minSize: 96,
    cell: ({ getValue }) => <LinkStatusBadge status={getValue()} />,
  }),
  columnHelper.accessor('destination', {
    id: 'destination',
    header: 'Destination',
    size: 240,
    minSize: 160,
    cell: ({ getValue }) => (
      <TruncatedText
        value={stripProtocol(getValue())}
        title={getValue()}
        tone='secondary'
      />
    ),
  }),
  columnHelper.accessor('clicks', {
    id: 'clicks',
    header: 'Clicks',
    size: 88,
    minSize: 72,
    meta: { align: 'right' },
    cell: ({ getValue }) => {
      const clicks = getValue();
      return clicks === null ? (
        <EmptyCell />
      ) : (
        <span className='tabular-nums'>{clicks}</span>
      );
    },
  }),
  columnHelper.display({
    id: 'campaign',
    header: 'Campaign',
    size: 160,
    minSize: 120,
    cell: ({ row }) => {
      const value = row.original.campaign ?? row.original.utmSummary;
      return value ? (
        <TruncatedText value={value} tone='secondary' />
      ) : (
        <EmptyCell />
      );
    },
  }),
  columnHelper.accessor('jovieUrl', {
    id: 'jovieUrl',
    header: 'Jovie Link',
    size: 220,
    minSize: 160,
    cell: ({ getValue, row }) => (
      <LinkInspectorButton rowId={row.original.id} url={getValue()} />
    ),
  }),
] as ColumnDef<LinkRow, unknown>[];
