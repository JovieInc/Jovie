'use client';
// @coverage-via apps/web/tests/unit/admin/LeadTable.test.tsx

import { Badge, Button } from '@jovie/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Fingerprint,
  Loader2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/components/feedback';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { HeaderSearchAction } from '@/components/molecules/HeaderSearchAction';
import {
  createMultiFieldFilterFn,
  PageToolbar,
  PageToolbarTabButton,
  TableEmptyState,
} from '@/components/organisms/table';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import { APP_ROUTES } from '@/constants/routes';
import { AdminStepUp } from '@/features/admin/AdminStepUp';
import { AdminDataTable } from '@/features/admin/table/AdminDataTable';
import { useSearchUrlSync } from '@/hooks/useSearchUrlSync';
import { SKELETON_ROW_COUNT } from '@/lib/constants/layout';
import {
  type AdminLead,
  isForbiddenError,
  queryKeys,
  useLeadsInfiniteQuery,
  useUpdateLeadStatusMutation,
} from '@/lib/queries';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';

const LeadScout = dynamic(() => import('./LeadScout'), {
  loading: () => (
    <p role='status' className='p-4 text-app'>
      Loading scout…
    </p>
  ),
});

const STATUS_OPTIONS = [
  { value: 'scout', label: 'Scout' },
  { value: '', label: 'All' },
  { value: 'discovered', label: 'Discovered' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'disqualified', label: 'Disqualified' },
  { value: 'approved', label: 'Approved' },
  { value: 'ingested', label: 'Ingested' },
  { value: 'rejected', label: 'Rejected' },
] as const;

// Client-side filter searches across handle, display name, and email
const leadFilterFn = createMultiFieldFilterFn<AdminLead>([
  r => r.linktreeHandle,
  r => r.displayName,
  r => r.contactEmail,
  r => r.linktreeUrl,
]);

const STATUS_VARIANT: Record<
  string,
  'primary' | 'secondary' | 'success' | 'warning' | 'error'
> = {
  discovered: 'secondary',
  qualified: 'success',
  disqualified: 'error',
  approved: 'primary',
  ingested: 'secondary',
  rejected: 'error',
};

const columnHelper = createColumnHelper<AdminLead>();

interface LeadTableProps {
  readonly refreshKey?: number;
  readonly initialSearch?: string;
  readonly basePath?: string;
  readonly funnelCounts?: Record<string, number>;
}

interface ActioningState {
  id: string;
  status: 'approved' | 'rejected';
}

function getEmptyDescription(search: string, statusFilter: string): string {
  if (search) return 'No leads match your search';
  if (statusFilter) return 'Try a different status filter';
  return 'No leads have been discovered yet';
}

function LeadActionsCell({
  lead,
  onUpdateStatus,
  actioning,
}: {
  readonly lead: AdminLead;
  readonly onUpdateStatus: (
    id: string,
    status: 'approved' | 'rejected'
  ) => void;
  readonly actioning: ActioningState | null;
}) {
  if (lead.status !== 'qualified' && lead.status !== 'discovered') {
    return null;
  }

  const isBusy = actioning?.id === lead.id;
  const isApproving = isBusy && actioning?.status === 'approved';

  return (
    <div className='flex gap-1'>
      <Button
        type='button'
        variant='ghost'
        size='icon'
        onClick={() => onUpdateStatus(lead.id, 'approved')}
        disabled={isBusy}
        className='h-auto w-auto rounded-full p-1 text-success hover:bg-success/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-success/50 disabled:opacity-50'
        aria-label={`Approve ${lead.displayName || lead.linktreeHandle}`}
      >
        {isApproving ? (
          <Loader2 className='h-4 w-4 animate-spin' />
        ) : (
          <Check className='h-4 w-4' />
        )}
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon'
        onClick={() => onUpdateStatus(lead.id, 'rejected')}
        disabled={isBusy}
        className='h-auto w-auto rounded-full p-1 text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive/50 disabled:opacity-50'
        aria-label={`Reject ${lead.displayName || lead.linktreeHandle}`}
      >
        <X className='h-4 w-4' />
      </Button>
    </div>
  );
}

function renderNameHandleCell({ row }: { row: { original: AdminLead } }) {
  const lead = row.original;
  return (
    <PersonCell
      name={lead.displayName || lead.linktreeHandle}
      secondary={
        <a
          href={lead.linktreeUrl}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex items-center gap-1 hover:text-primary-token'
          onClick={event => event.stopPropagation()}
        >
          @{lead.linktreeHandle}
          <ExternalLink className='h-3 w-3' aria-hidden='true' />
        </a>
      }
    />
  );
}

function renderStatusBadgeCell({ getValue }: { getValue: () => string }) {
  const status = getValue();
  return (
    <Badge variant={STATUS_VARIANT[status] ?? 'secondary'}>{status}</Badge>
  );
}

function renderFitScoreCell({ getValue }: { getValue: () => number | null }) {
  const score = getValue();
  if (score === null) {
    return <span className='text-tertiary-token'>Not scored</span>;
  }
  return <span className='tabular-nums'>{score}</span>;
}

function leadSignals(lead: AdminLead) {
  return [
    lead.hasSpotifyLink && 'Spotify',
    lead.hasPaidTier && 'Paid',
    lead.hasInstagram && 'IG',
    lead.contactEmail && 'Email',
    lead.hasTrackingPixels && 'Pixel',
  ].filter((signal): signal is string => Boolean(signal));
}

type LeadEnrichmentColumnId = 'fitScore' | 'signals' | 'tools';

/**
 * Enrichment columns with no data in any loaded row. Hidden rather than
 * rendering a column of placeholders; never hidden before rows load.
 */
export function getEmptyLeadEnrichmentColumns(
  leads: readonly AdminLead[]
): ReadonlySet<LeadEnrichmentColumnId> {
  const empty = new Set<LeadEnrichmentColumnId>();
  if (leads.length === 0) return empty;
  if (leads.every(lead => lead.fitScore === null)) empty.add('fitScore');
  if (!leads.some(lead => leadSignals(lead).length)) empty.add('signals');
  if (leads.every(lead => lead.musicToolsDetected.length === 0)) {
    empty.add('tools');
  }
  return empty;
}

function renderSignalsCell({ row }: { row: { original: AdminLead } }) {
  const signals = leadSignals(row.original);
  if (!signals.length) {
    return <span className='text-tertiary-token'>None</span>;
  }
  return (
    <div className='flex gap-1'>
      {signals.map(signal => (
        <Badge key={signal} variant='secondary' className='text-2xs'>
          {signal}
        </Badge>
      ))}
    </div>
  );
}

function renderToolsCell({ row }: { row: { original: AdminLead } }) {
  const tools = row.original.musicToolsDetected;
  if (tools.length === 0) {
    return <span className='text-tertiary-token'>None detected</span>;
  }
  return <span className='text-secondary-token'>{tools.join(', ')}</span>;
}

/** Build column definitions for leads table (file-level to satisfy S6478). */
function buildLeadColumns(deps: {
  updateLeadStatus: (id: string, status: 'approved' | 'rejected') => void;
  actioningRef: { current: ActioningState | null };
}) {
  return [
    columnHelper.accessor('displayName', {
      header: 'Name / Handle',
      size: 200,
      cell: renderNameHandleCell,
    }),
    columnHelper.accessor('status', {
      header: 'Status',
      size: 100,
      cell: renderStatusBadgeCell,
    }),
    columnHelper.accessor('fitScore', {
      id: 'fitScore',
      header: 'Score',
      size: 70,
      cell: renderFitScoreCell,
    }),
    columnHelper.display({
      id: 'signals',
      header: 'Signals',
      size: 180,
      cell: renderSignalsCell,
    }),
    columnHelper.display({
      id: 'tools',
      header: 'Tools',
      size: 140,
      cell: renderToolsCell,
    }),
    columnHelper.display({
      id: 'actions',
      header: 'Actions',
      size: 80,
      cell: ({ row }) => (
        <LeadActionsCell
          lead={row.original}
          onUpdateStatus={deps.updateLeadStatus}
          actioning={deps.actioningRef.current}
        />
      ),
    }),
  ];
}

export function LeadTable({
  refreshKey = 0,
  initialSearch = '',
  basePath = APP_ROUTES.ADMIN_LEADS,
  funnelCounts,
}: Readonly<LeadTableProps>) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const scouting = statusFilter === 'scout';
  const [search, setSearch] = useState(initialSearch);
  const [actioning, setActioning] = useState<ActioningState | null>(null);
  const actioningRef = useRef<ActioningState | null>(null);
  // eslint-disable-next-line react-hooks/refs -- Pre-existing render-time ref sync; refactor is out of JOV-4869 scope.
  actioningRef.current = actioning;

  // Debounced URL sync (no navigation)
  useSearchUrlSync(search, basePath);

  const {
    data,
    error,
    isLoading,
    isError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useLeadsInfiniteQuery({
    sortBy: 'createdAt',
    status: scouting ? undefined : statusFilter || undefined,
  });

  const updateLeadStatusMutation = useUpdateLeadStatusMutation();

  const leads = useMemo(() => {
    const rows = data?.pages.flatMap(page => page.rows) ?? [];
    const seen = new Set<string>();

    return rows.filter(row => {
      if (seen.has(row.id)) {
        return false;
      }
      seen.add(row.id);
      return true;
    });
  }, [data]);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (refreshKey > 0) {
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.leads.all(),
      });
    }
  }, [queryClient, refreshKey]);

  const updateLeadStatus = useCallback(
    async (id: string, status: 'approved' | 'rejected') => {
      setActioning({ id, status });
      try {
        const result = await updateLeadStatusMutation.mutateAsync({
          id,
          status,
        });

        if (status === 'approved' && result.ingestion) {
          if (result.ingestion.success) {
            toast.success(
              `Lead approved and ingested as @${result.ingestion.profileUsername}`
            );
          } else {
            toast.warning(
              `Lead approved but ingestion failed: ${result.ingestion.error}`
            );
          }
        } else {
          toast.success(`Lead ${status}`);
        }

        await queryClient.invalidateQueries({
          queryKey: queryKeys.admin.leads.all(),
        });
      } catch {
        toast.error(`Failed to ${status} lead`);
      } finally {
        setActioning(null);
      }
    },
    [updateLeadStatusMutation, queryClient]
  );

  // Stable string key so columns only rebuild when emptiness changes.
  const emptyEnrichmentKey = [...getEmptyLeadEnrichmentColumns(leads)].join(
    ','
  );
  const columns = useMemo(() => {
    const hidden = new Set(emptyEnrichmentKey.split(',').filter(Boolean));
    // eslint-disable-next-line react-hooks/refs -- Pre-existing pattern; ref only read inside column event handlers. Out of JOV-4869 scope.
    return buildLeadColumns({
      updateLeadStatus,
      actioningRef,
    }).filter(column => column.id === undefined || !hidden.has(column.id));
  }, [updateLeadStatus, emptyEnrichmentKey]);

  const handleLoadMore = useCallback(() => {
    fetchNextPage().catch(() => {}); // NOSONAR — fire-and-forget, errors handled by React Query
  }, [fetchNextPage]);

  const handleRetry = useCallback(() => {
    refetch().catch(() => {});
  }, [refetch]);

  return (
    <ContentSurfaceCard surface='table' className='overflow-hidden'>
      <PageToolbar
        className='border-b border-subtle'
        start={STATUS_OPTIONS.map(opt => {
          const count =
            funnelCounts && opt.value ? funnelCounts[opt.value] : undefined;
          const label =
            count === undefined ? opt.label : `${opt.label} (${count})`;
          return (
            <PageToolbarTabButton
              key={opt.value}
              label={label}
              active={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
            />
          );
        })}
        end={
          <HeaderSearchAction
            searchValue={search}
            onSearchValueChange={setSearch}
            placeholder='Search handle or name...'
            ariaLabel='Search leads'
            submitAriaLabel='Search leads'
            tooltipLabel='Search'
          />
        }
      />
      {isError && leads.length > 0 && (
        <div className='flex items-center gap-2 border-b border-subtle bg-warning/5 px-4 py-2 text-app text-warning'>
          <AlertTriangle className='h-3.5 w-3.5 shrink-0' />
          <span className='min-w-0 flex-1'>
            Unable to refresh leads. Showing cached data.
          </span>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={handleRetry}
          >
            Retry
          </Button>
        </div>
      )}
      {scouting && !isLoading && (!isError || leads.length > 0) ? (
        <LeadScout
          leads={leads}
          search={search}
          more={Boolean(hasNextPage)}
          loadingMore={isFetchingNextPage}
          loadMore={handleLoadMore}
        />
      ) : (
        <AdminDataTable
          data={leads}
          columns={columns as ColumnDef<AdminLead, unknown>[]}
          isLoading={isLoading}
          globalFilter={search}
          onGlobalFilterChange={setSearch}
          enableFiltering
          globalFilterFn={leadFilterFn}
          getRowId={row => row.id}
          rowMode='compact'
          skeletonRows={SKELETON_ROW_COUNT.TABLE}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          onLoadMore={handleLoadMore}
          emptyState={
            isError ? (
              isForbiddenError(error) ? (
                <TableEmptyState
                  heading='Admin verification required'
                  description='Unlock admin access to view leads.'
                  icon={<Fingerprint className='h-4 w-4' />}
                  actionSlot={<AdminStepUp />}
                />
              ) : (
                <TableEmptyState
                  heading='Unable to load leads'
                  description='Try again in a moment.'
                  icon={<AlertTriangle className='h-4 w-4' />}
                  action={{
                    label: 'Retry',
                    onClick: handleRetry,
                    variant: 'secondary',
                  }}
                />
              )
            ) : (
              <TableEmptyState
                heading='No leads found'
                description={getEmptyDescription(search, statusFilter)}
              />
            )
          }
        />
      )}
    </ContentSurfaceCard>
  );
}
