'use client';
// @coverage-via apps/web/tests/unit/app/surface-elevation-guardrails.test.ts

import { ClipboardCopy, MessageSquareText } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { TruncatedText } from '@/components/atoms/TruncatedText';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { useAdminPeopleRightPanel } from '@/components/features/admin/AdminPeopleRightPanelProvider';
import { toast } from '@/components/feedback';
import {
  DrawerCardActionBar,
  DrawerPropertyRow,
  DrawerSection,
  DrawerSurfaceCard,
  EntityHeader,
} from '@/components/molecules/drawer';
import { EmptyState } from '@/components/molecules/EmptyState';
import {
  type ContextMenuItemType,
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbarActionButton,
  rowState,
} from '@/components/organisms/table';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { AdminDetailRail } from '@/features/admin/layout/AdminDetailRail';
import { AdminDataTable } from '@/features/admin/table/AdminDataTable';
import { AdminTableSubheader } from '@/features/admin/table/AdminTableHeader';
import { AdminTableShell } from '@/features/admin/table/AdminTableShell';
import { useDismissFeedbackMutation } from '@/lib/queries';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import {
  buildFeedbackActions,
  feedbackActionsToContextMenuItems,
  feedbackActionsToDropdownItems,
} from './feedback-actions';

interface FeedbackRow {
  id: string;
  message: string;
  source: string;
  status: 'pending' | 'dismissed';
  classification: 'bug_verifiable' | 'feature_or_change' | 'noise' | null;
  disposition:
    | 'pending'
    | 'auto_remediation'
    | 'duplicate'
    | 'pending_summer'
    | 'cert_required'
    | 'now'
    | 'later'
    | 'never';
  createdAtIso: string;
  dismissedAtIso: string | null;
  user: {
    id: string | null;
    name: string | null;
    email: string | null;
    clerkId: string | null;
  };
  context: Record<string, unknown>;
}

interface AdminFeedbackTableProps {
  readonly items: FeedbackRow[];
  readonly loadError?: string | null;
}

function getFeedbackUserLabel(user: FeedbackRow['user']): string {
  return user.name ?? user.email ?? 'Unknown user';
}

function formatFeedbackAsMarkdown(item: FeedbackRow): string {
  const userName = getFeedbackUserLabel(item.user);
  const date = new Date(item.createdAtIso).toLocaleString();
  const context = (item.context as { pathname?: string })?.pathname;

  let md = `## Feedback from @${userName} — ${date}\n\n`;
  md += `> ${item.message.replaceAll('\n', '\n> ')}\n\n`;
  if (context) {
    md += `**Context:** ${context}\n`;
  }
  if (item.user.email) {
    md += `**User:** ${item.user.email}\n`;
  }
  md += `**Source:** ${item.source}\n`;
  return md;
}

const columnHelper = createColumnHelper<FeedbackRow>();

// biome-ignore lint/suspicious/noExplicitAny: TanStack Table cell renderers require any for getValue typing
function renderUserCell({ getValue }: { getValue: () => any }) {
  const user = getValue() as FeedbackRow['user'];
  return (
    <span className='text-app font-medium text-primary-token'>
      {getFeedbackUserLabel(user)}
    </span>
  );
}

// biome-ignore lint/suspicious/noExplicitAny: TanStack Table cell renderers require any for getValue typing
function renderMessageCell({ getValue }: { getValue: () => any }) {
  return (
    <TruncatedText lines={2} className='text-primary-token'>
      {getValue() as string}
    </TruncatedText>
  );
}

// biome-ignore lint/suspicious/noExplicitAny: TanStack Table cell renderers require any for getValue typing
function renderSubmittedCell({ getValue }: { getValue: () => any }) {
  return (
    <span className='whitespace-nowrap'>
      {new Date(getValue()).toLocaleString()}
    </span>
  );
}

// biome-ignore lint/suspicious/noExplicitAny: TanStack Table cell renderers require any for getValue typing
function renderStatusCell({ getValue }: { getValue: () => any }) {
  const status = getValue() as FeedbackRow['status'];
  return (
    <span
      className={
        status === 'dismissed'
          ? 'inline-flex min-h-6 items-center rounded bg-surface-0 px-1.5 py-0.5 text-2xs font-medium tracking-tight text-tertiary-token'
          : 'inline-flex min-h-6 items-center rounded bg-surface-1 px-1.5 py-0.5 text-2xs font-medium tracking-tight text-secondary-token'
      }
    >
      {status}
    </span>
  );
}

function DispositionCell({ row }: { readonly row: FeedbackRow }) {
  const label = row.classification
    ? `${row.classification.replaceAll('_', ' ')} · ${row.disposition.replaceAll('_', ' ')}`
    : row.disposition.replaceAll('_', ' ');
  return (
    <span className='inline-flex min-h-6 items-center rounded bg-surface-1 px-1.5 py-0.5 text-2xs font-medium tracking-tight whitespace-nowrap text-secondary-token'>
      {label}
    </span>
  );
}

function FeedbackActionsCell({
  row,
  getContextMenuItems,
}: {
  readonly row: FeedbackRow;
  readonly getContextMenuItems: (item: FeedbackRow) => ContextMenuItemType[];
}) {
  const items = convertContextMenuItems(getContextMenuItems(row));
  return (
    <div className='flex items-center justify-end'>
      <TableActionMenu items={items} align='end' />
    </div>
  );
}

/** Build column definitions for feedback table (file-level to satisfy S6478). */
function buildFeedbackColumns(deps: {
  getContextMenuItems: (item: FeedbackRow) => ContextMenuItemType[];
  // biome-ignore lint/suspicious/noExplicitAny: TanStack Table requires any for mixed-value-type column arrays
}): ColumnDef<FeedbackRow, any>[] {
  return [
    columnHelper.accessor('createdAtIso', {
      id: 'submitted',
      header: 'Submitted',
      cell: renderSubmittedCell,
      size: 180,
    }),
    columnHelper.accessor('user', {
      id: 'user',
      header: 'User',
      cell: renderUserCell,
      size: 200,
    }),
    columnHelper.accessor('message', {
      id: 'message',
      header: 'Feedback',
      cell: renderMessageCell,
      size: 400,
    }),
    columnHelper.accessor('status', {
      id: 'status',
      header: 'Status',
      cell: renderStatusCell,
      size: 120,
    }),
    columnHelper.display({
      id: 'disposition',
      header: 'Disposition',
      cell: ({ row }) => <DispositionCell row={row.original} />,
      size: 200,
    }),
    columnHelper.display({
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <FeedbackActionsCell
          row={row.original}
          getContextMenuItems={deps.getContextMenuItems}
        />
      ),
      size: 48,
    }),
  ];
}

function formatDismissedLabel(dismissedAtIso: string | null): string {
  if (!dismissedAtIso) return 'Dismissed';
  return `Dismissed ${new Date(dismissedAtIso).toLocaleString()}`;
}

function AdminFeedbackDetailPanel({
  selected,
  isDismissPending,
  dismissRow,
  copyRowAsMarkdown,
  onClose,
}: {
  readonly selected: FeedbackRow | null;
  readonly isDismissPending: (id: string) => boolean;
  readonly dismissRow: (item: FeedbackRow) => Promise<void>;
  readonly copyRowAsMarkdown: (item: FeedbackRow) => Promise<void>;
  readonly onClose: () => void;
}) {
  const selectedActions = selected
    ? buildFeedbackActions(selected, {
        onCopyAsMarkdown: item => {
          void copyRowAsMarkdown(item);
        },
        onDismiss: item => {
          void dismissRow(item);
        },
        isDismissPending,
      })
    : [];

  return (
    <AdminDetailRail
      isOpen={Boolean(selected)}
      ariaLabel='Feedback details'
      scrollStrategy='shell'
      onClose={onClose}
      contextMenuItems={feedbackActionsToDropdownItems(selectedActions)}
      headerMode='minimal'
      hideMinimalHeaderBar
      isEmpty={!selected}
      emptyMessage='Select a feedback row to view details.'
      entityHeader={
        selected ? (
          <DrawerSurfaceCard variant='flat' className='overflow-hidden'>
            <div className='py-3.5'>
              <EntityHeader
                eyebrow='Feedback'
                title={getFeedbackUserLabel(selected.user)}
                subtitle={selected.user.email ?? 'No email available'}
                meta={
                  <div className='space-y-1 text-xs leading-4 text-secondary-token'>
                    <p>
                      Source: {selected.source} ·{' '}
                      {new Date(selected.createdAtIso).toLocaleString()}
                    </p>
                    <p className='text-tertiary-token'>
                      {selected.status === 'dismissed'
                        ? formatDismissedLabel(selected.dismissedAtIso)
                        : 'Marked as pending'}
                    </p>
                  </div>
                }
                actions={
                  <DrawerCardActionBar
                    primaryActions={[]}
                    overflowActions={selectedActions}
                    onClose={onClose}
                    overflowTriggerPlacement='card-top-right'
                    overflowTriggerIcon='vertical'
                    className='border-0 bg-transparent px-0 py-0'
                  />
                }
                bodyClassName='pr-9'
              />
            </div>
          </DrawerSurfaceCard>
        ) : undefined
      }
    >
      {selected ? (
        <>
          <DrawerSection title='User' className='space-y-1.5' surface='plain'>
            <div className='space-y-1'>
              <DrawerPropertyRow
                label='User'
                labelWidth={84}
                value={getFeedbackUserLabel(selected.user)}
              />
              <DrawerPropertyRow
                label='Email'
                labelWidth={84}
                value={selected.user.email ?? 'No email available'}
              />
              <DrawerPropertyRow
                label='Clerk ID'
                labelWidth={84}
                value={selected.user.clerkId ?? 'N/A'}
              />
            </div>
          </DrawerSection>

          <DrawerSection
            title='Disposition'
            className='space-y-1.5'
            surface='plain'
          >
            <div className='space-y-1'>
              <DrawerPropertyRow
                label='Class'
                labelWidth={84}
                value={selected.classification ?? 'unclassified'}
              />
              <DrawerPropertyRow
                label='Outcome'
                labelWidth={84}
                value={selected.disposition}
              />
            </div>
          </DrawerSection>

          <DrawerSection
            title='Feedback'
            collapsible={false}
            className='space-y-1.5'
            surface='plain'
          >
            <div className='rounded-md bg-surface-0 px-2.5 py-2 text-xs leading-[19px] whitespace-pre-wrap text-primary-token'>
              {selected.message}
            </div>
          </DrawerSection>

          <DrawerSection
            title='Context'
            collapsible={false}
            className='space-y-1.5'
            surface='plain'
          >
            <div className='overflow-auto rounded-md bg-surface-0 p-0'>
              <pre className='p-2.5 text-3xs leading-4 text-secondary-token'>
                {JSON.stringify(selected.context, null, 2)}
              </pre>
            </div>
          </DrawerSection>
        </>
      ) : null}
    </AdminDetailRail>
  );
}

export function AdminFeedbackTable({
  items,
  loadError = null,
}: Readonly<AdminFeedbackTableProps>) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { mutateAsync: dismissFeedback } = useDismissFeedbackMutation();
  const [rows, setRows] = useState(items);
  const [dismissingIds, setDismissingIds] = useState<Record<string, true>>({});
  const dismissingIdsRef = useRef<Set<string>>(new Set());

  const selected = useMemo(
    () => rows.find(item => item.id === selectedId) ?? null,
    [rows, selectedId]
  );

  const isDismissPending = useCallback(
    (id: string) => Boolean(dismissingIds[id]),
    [dismissingIds]
  );

  const dismissRow = useCallback(
    async (item: FeedbackRow) => {
      if (item.status === 'dismissed') return;
      if (dismissingIdsRef.current.has(item.id)) return;

      dismissingIdsRef.current.add(item.id);
      setDismissingIds(current => ({ ...current, [item.id]: true }));

      try {
        await dismissFeedback(item.id);
        setRows(current =>
          current.map(row =>
            row.id === item.id
              ? {
                  ...row,
                  status: 'dismissed' as const,
                  dismissedAtIso: new Date().toISOString(),
                }
              : row
          )
        );
      } catch {
        // Error toast handled by mutation's onError callback
      } finally {
        dismissingIdsRef.current.delete(item.id);
        setDismissingIds(current => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
      }
    },
    [dismissFeedback]
  );

  const copyRowAsMarkdown = useCallback(async (item: FeedbackRow) => {
    await navigator.clipboard.writeText(formatFeedbackAsMarkdown(item));
    toast.success('Copied to clipboard');
  }, []);

  const getContextMenuItems = useCallback(
    (item: FeedbackRow): ContextMenuItemType[] =>
      feedbackActionsToContextMenuItems(
        buildFeedbackActions(item, {
          onCopyAsMarkdown: feedback => {
            void copyRowAsMarkdown(feedback);
          },
          onDismiss: feedback => {
            void dismissRow(feedback);
          },
          isDismissPending,
        })
      ),
    [copyRowAsMarkdown, dismissRow, isDismissPending]
  );

  const copyAllAsMarkdown = useCallback(async () => {
    const markdown = rows
      .map(item => formatFeedbackAsMarkdown(item))
      .join('\n---\n\n');
    await navigator.clipboard.writeText(markdown);
    toast.success(`Copied ${rows.length} items to clipboard`);
  }, [rows]);

  // biome-ignore lint/suspicious/noExplicitAny: TanStack Table requires any for mixed-value-type column arrays
  const columns = useMemo<ColumnDef<FeedbackRow, any>[]>(
    // eslint-disable-next-line react-hooks/refs -- Pre-existing pattern; ref only read inside column event handlers. Out of JOV-4869 scope.
    () => buildFeedbackColumns({ getContextMenuItems }),
    [getContextMenuItems]
  );

  // Arrow keys update the detail pane (always visible in split view)
  const handleFocusedRowChange = useCallback(
    (index: number) => {
      if (rows[index]) {
        setSelectedId(rows[index].id);
      }
    },
    [rows]
  );

  const getRowClassName = useCallback(
    (row: FeedbackRow) =>
      row.id === selectedId
        ? `group cursor-pointer ${rowState.selected}`
        : `group cursor-pointer ${rowState.hover}`,
    [selectedId]
  );

  const detailPanel = useMemo(
    () => (
      <AdminFeedbackDetailPanel
        selected={selected}
        isDismissPending={isDismissPending}
        dismissRow={dismissRow}
        copyRowAsMarkdown={copyRowAsMarkdown}
        onClose={() => setSelectedId(null)}
      />
    ),
    [copyRowAsMarkdown, dismissRow, isDismissPending, selected]
  );
  useAdminPeopleRightPanel(detailPanel);

  return (
    <div className='h-full min-h-155 overflow-hidden bg-(--app-shell-content-surface)'>
      <AdminTableSubheader
        start={
          <span className={PAGE_TOOLBAR_META_TEXT_CLASS}>
            {rows.length} item{rows.length === 1 ? '' : 's'}
          </span>
        }
        end={
          <PageToolbarActionButton
            label='Copy All As Markdown'
            ariaLabel='Copy all feedback as Markdown'
            tooltipLabel='Copy all as Markdown'
            iconOnly
            disabled={rows.length === 0}
            onClick={copyAllAsMarkdown}
            icon={<ClipboardCopy className='h-3.5 w-3.5' />}
          />
        }
      />
      <AdminTableShell testId='admin-feedback-table'>
        {() => (
          <AdminDataTable
            data={rows}
            columns={columns}
            getRowId={row => row.id}
            getRowClassName={getRowClassName}
            onRowClick={row => setSelectedId(row.id)}
            onFocusedRowChange={handleFocusedRowChange}
            getContextMenuItems={getContextMenuItems}
            emptyState={
              <div className='flex min-h-55 flex-1 flex-col items-center justify-center border-t border-subtle bg-surface-0 px-4 py-6 text-center'>
                <EmptyState
                  icon={
                    <MessageSquareText className='h-5 w-5' aria-hidden='true' />
                  }
                  heading={
                    loadError ? 'Feedback unavailable' : 'No feedback found'
                  }
                  description={
                    loadError
                      ? 'The feedback table could not load. Check the server logs before treating this as zero feedback.'
                      : 'New feedback will appear here once users submit it.'
                  }
                  className='py-4'
                />
              </div>
            }
          />
        )}
      </AdminTableShell>
    </div>
  );
}
