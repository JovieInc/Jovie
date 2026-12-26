'use client';

import { TableIssueSummary } from '@/components/organisms/table/molecules/TableIssueSummary';

// @coverage-via apps/web/tests/unit/app/admin-releases-table-normalization.test.ts

import { Avatar, AvatarFallback, AvatarImage } from '@jovie/ui';
import {
  AlertTriangle,
  ExternalLink,
  Image as ImageIcon,
  Link2Off,
  Music,
  Tag,
  User,
} from 'lucide-react';
import { useCallback, useMemo } from 'react';
import {
  createMultiFieldFilterFn,
  PAGE_TOOLBAR_END_GROUP_CLASS,
  PAGE_TOOLBAR_META_TEXT_CLASS,
  TableEmptyState,
} from '@/components/organisms/table';
import { TABLE_CELL_MULTILINE_CONTENT_CLASSNAME } from '@/components/organisms/table/atoms/TableCell';
import { APP_ROUTES } from '@/constants/routes';
import { AdminDataTable } from '@/features/admin/table/AdminDataTable';
import { AdminTableSubheader } from '@/features/admin/table/AdminTableHeader';
import { AdminTableShell } from '@/features/admin/table/AdminTableShell';
import type { AdminReleaseRow } from '@/lib/admin/types';
import {
  type AdminReleasesSort,
  useAdminReleasesInfiniteQuery,
  useStartImpersonationMutation,
} from '@/lib/queries';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';

interface AdminReleasesTableProps {
  readonly releases: AdminReleaseRow[];
  readonly pageSize: number;
  readonly total: number;
  readonly search: string;
  readonly sort: AdminReleasesSort;
  readonly clientFilter?: string;
}

const columnHelper = createColumnHelper<AdminReleaseRow>();

const RELEASE_TYPE_VARIANTS: Record<string, string> = {
  single: 'bg-secondary-token/10 text-secondary-token',
  album: 'bg-secondary-token/10 text-secondary-token',
  ep: 'bg-secondary-token/10 text-secondary-token',
  compilation: 'bg-secondary-token/10 text-secondary-token',
};

const SOURCE_TYPE_VARIANTS: Record<string, string> = {
  manual: 'bg-secondary-token/10 text-secondary-token',
  admin: 'bg-secondary-token/10 text-secondary-token',
  ingested: 'bg-secondary-token/10 text-secondary-token',
};

function ReleaseTypeBadge({ type }: { readonly type: string }) {
  const variant =
    RELEASE_TYPE_VARIANTS[type] ??
    'bg-secondary-token/10 text-secondary-token border border-secondary-token/20';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-1.5 py-0.5 text-3xs font-medium capitalize',
        variant
      )}
    >
      {type}
    </span>
  );
}

function SourceTypeBadge({ type }: { readonly type: string }) {
  const variant =
    SOURCE_TYPE_VARIANTS[type] ?? 'bg-secondary-token/10 text-secondary-token';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-1.5 py-0.5 text-3xs font-medium capitalize',
        variant
      )}
    >
      {type}
    </span>
  );
}

function IssuesPills({ row }: { readonly row: AdminReleaseRow }) {
  const issues: Array<{ label: string; icon: React.ReactNode }> = [];

  if (row.missingArtwork) {
    issues.push({
      label: 'No Artwork',
      icon: <ImageIcon className='size-2.5' />,
    });
  }
  if (row.noProviders) {
    issues.push({
      label: 'No Providers',
      icon: <Link2Off className='size-2.5' />,
    });
  }
  if (row.noUpc) {
    issues.push({ label: 'No UPC', icon: <Tag className='size-2.5' /> });
  }
  if (row.zeroTracks) {
    issues.push({
      label: '0 Tracks',
      icon: <Music className='size-2.5' />,
    });
  }

  return <TableIssueSummary issues={issues} />;
}

function formatDate(
  date: Date | string | null,
  kind: 'releaseDate' | 'createdAt'
): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    timeZone: kind === 'releaseDate' ? 'UTC' : undefined,
    day: 'numeric',
  });
}

function createColumns(): ColumnDef<AdminReleaseRow, unknown>[] {
  return [
    columnHelper.display({
      id: 'release',
      meta: { cellContentClassName: TABLE_CELL_MULTILINE_CONTENT_CLASSNAME },
      header: 'Release',
      size: 280,
      cell: ({ row }) => {
        const release = row.original;
        return (
          <div className='flex min-h-10 items-center gap-3'>
            <div className='relative h-9 w-9 max-h-9 max-w-9 shrink-0 overflow-hidden rounded-md bg-secondary-token/10'>
              {release.artworkUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- admin table thumbnail, no optimization needed
                <img
                  src={release.artworkUrl}
                  alt=''
                  width={36}
                  height={36}
                  className='block h-9 w-9 max-h-9 max-w-9 object-cover'
                  loading='lazy'
                />
              ) : (
                <div className='flex size-full items-center justify-center text-tertiary-token'>
                  <Music className='size-4' />
                </div>
              )}
            </div>
            <div className='min-w-0'>
              <p className='truncate text-app font-medium text-primary-token'>
                {release.title}
              </p>
              <ReleaseTypeBadge type={release.releaseType} />
            </div>
          </div>
        );
      },
    }),
    columnHelper.display({
      id: 'issues',
      meta: { cellContentClassName: TABLE_CELL_MULTILINE_CONTENT_CLASSNAME },
      header: 'Issues',
      size: 160,
      cell: ({ row }) => <IssuesPills row={row.original} />,
    }),
    columnHelper.display({
      id: 'artist',
      meta: { cellContentClassName: TABLE_CELL_MULTILINE_CONTENT_CLASSNAME },
      header: 'Artist',
      size: 200,
      cell: ({ row }) => {
        const release = row.original;
        return (
          <div className='flex items-center gap-2'>
            <Avatar
              seed={release.creatorProfileId}
              name={release.artistDisplayName ?? undefined}
              size='md'
            >
              {release.artistAvatarUrl ? (
                <AvatarImage src={release.artistAvatarUrl} alt='' />
              ) : null}
              <AvatarFallback>
                <User className='size-3' />
              </AvatarFallback>
            </Avatar>
            <div className='min-w-0'>
              <p className='truncate text-xs font-medium text-primary-token'>
                @{release.artistUsername}
              </p>
              {release.artistDisplayName ? (
                <p className='truncate text-2xs text-tertiary-token'>
                  {release.artistDisplayName}
                </p>
              ) : null}
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor('providerCount', {
      header: 'Providers',
      size: 90,
      cell: ({ getValue }) => {
        const count = getValue();
        if (count === 0) {
          return (
            <span className='inline-flex items-center rounded-full bg-error/10 px-1.5 py-0.5 text-2xs font-medium text-error'>
              0
            </span>
          );
        }
        return <span className='text-xs text-secondary-token'>{count}</span>;
      },
    }),
    columnHelper.accessor('sourceType', {
      header: 'Source',
      size: 90,
      cell: ({ getValue }) => <SourceTypeBadge type={getValue()} />,
    }),
    columnHelper.accessor('releaseDate', {
      header: 'Release Date',
      size: 110,
      cell: ({ getValue }) => (
        <span className='text-xs text-secondary-token'>
          {formatDate(getValue(), 'releaseDate')}
        </span>
      ),
    }),
    columnHelper.accessor('createdAt', {
      header: 'Ingested',
      size: 110,
      cell: ({ getValue }) => (
        <span className='text-xs text-secondary-token'>
          {formatDate(getValue(), 'createdAt')}
        </span>
      ),
    }),
  ] as ColumnDef<AdminReleaseRow, unknown>[];
}

function getContextMenuItems(
  release: AdminReleaseRow,
  startImpersonation: (targetUserId: string) => void
) {
  const items = [
    {
      id: 'view-release',
      label: 'View On Jovie',
      icon: <ExternalLink className='size-3.5' />,
      onClick: () => {
        globalThis.open(`/${release.artistUsername}/${release.slug}`, '_blank');
      },
    },
    {
      id: 'view-profile',
      label: 'View Profile',
      icon: <User className='size-3.5' />,
      onClick: () => {
        globalThis.open(
          `${APP_ROUTES.ADMIN_CREATORS}?q=${encodeURIComponent(release.artistUsername)}`,
          '_blank'
        );
      },
    },
  ];

  if (release.artistUserId) {
    items.push({
      id: 'impersonate',
      label: 'Impersonate',
      icon: <AlertTriangle className='size-3.5' />,
      onClick: () => startImpersonation(release.artistUserId ?? ''),
    });
  }

  return items;
}

// Client-side filter searches across title, artist handle, display name, UPC
const releaseFilterFn = createMultiFieldFilterFn<AdminReleaseRow>([
  r => r.title,
  r => r.artistUsername,
  r => r.artistDisplayName,
  r => r.upc,
  r => r.label,
]);

export function AdminReleasesTableUnified({
  releases: initialReleases,
  pageSize,
  total,
  search,
  sort,
  clientFilter,
}: Readonly<AdminReleasesTableProps>) {
  // Load all data without server-side search — filter client-side instead
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useAdminReleasesInfiniteQuery({
      sort,
      search: '',
      pageSize,
      initialData: { rows: initialReleases, total },
    });
  const { mutate: startImpersonation } = useStartImpersonationMutation();
  const handleStartImpersonation = useCallback(
    (targetUserId: string) => {
      startImpersonation(
        { targetUserId },
        {
          onSuccess: () => globalThis.location.assign(APP_ROUTES.DASHBOARD),
        }
      );
    },
    [startImpersonation]
  );

  const allReleases = useMemo(
    () => data?.pages.flatMap(page => page.rows) ?? initialReleases,
    [data?.pages, initialReleases]
  );

  const columns = useMemo(() => createColumns(), []);

  const emptyState = clientFilter ? (
    <TableEmptyState
      heading={`No releases match '${clientFilter}'`}
      description='Try a different search.'
    />
  ) : (
    <TableEmptyState
      heading='No releases found on the platform'
      description='Releases will appear here once artists add them.'
    />
  );

  return (
    <AdminTableShell
      toolbar={
        <AdminTableSubheader>
          <div className={PAGE_TOOLBAR_META_TEXT_CLASS}>
            {total.toLocaleString()} release{total === 1 ? '' : 's'}
          </div>
          <div className={PAGE_TOOLBAR_END_GROUP_CLASS} />
        </AdminTableSubheader>
      }
    >
      {() => (
        <AdminDataTable
          rowMode='compact'
          data={allReleases}
          columns={columns}
          getRowId={(row: AdminReleaseRow) => row.id}
          emptyState={emptyState}
          globalFilter={clientFilter ?? ''}
          enableFiltering={clientFilter !== undefined}
          globalFilterFn={releaseFilterFn}
          getContextMenuItems={(row: AdminReleaseRow) =>
            getContextMenuItems(row, handleStartImpersonation)
          }
          hasNextPage={hasNextPage ?? false}
          isFetchingNextPage={isFetchingNextPage}
          onLoadMore={fetchNextPage}
        />
      )}
    </AdminTableShell>
  );
}
