'use client';

import { Button, UserAvatar } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { HudStatusPill } from '@/app/app/(shell)/admin/ops/HudStatusPill';
import {
  AGENT_PRESENCE_LABEL,
  AGENT_PRESENCE_TONE,
} from '@/components/features/agent-room/AgentRoster';
import { rowState } from '@/components/organisms/table/table.styles';
import { AdminDataTable } from '@/features/admin/table/AdminDataTable';
import { AdminTableShell } from '@/features/admin/table/AdminTableShell';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import type {
  FleetAgentPresenceSnapshot,
  FleetAgentTableRow,
} from '@/lib/ovie/fleet-agents';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { formatTimestampUTC } from '@/lib/utils/date-formatting';

// The shell registers this inspector after hydration; keep its code separate
// from the immediately rendered roster without changing the initial selection.
const FleetAgentRail = dynamic(() =>
  import('./FleetAgentRail').then(module => module.FleetAgentRail)
);

// biome-ignore lint/suspicious/noExplicitAny: matches AdminDataTable legacy column helper typing
type FleetAgentColumn = ColumnDef<FleetAgentTableRow, any>;

const columnHelper = createColumnHelper<FleetAgentTableRow>();

function buildColumns(
  displayNames: Readonly<Record<string, string>>
): FleetAgentColumn[] {
  return [
    columnHelper.display({
      id: 'agent',
      header: 'Agent',
      cell: ({ row }) => {
        const name =
          displayNames[row.original.id] ?? row.original.defaultDisplayName;
        return (
          <span className='flex min-w-0 items-center gap-2'>
            <UserAvatar name={name} size='sm' />
            <span
              className='min-w-0 truncate text-app font-medium text-primary-token'
              data-testid='fleet-agent-name'
            >
              {name}
            </span>
          </span>
        );
      },
    }),
    columnHelper.accessor('presence', {
      header: 'Activity',
      cell: ({ getValue }) => {
        const presence = getValue();
        return (
          <HudStatusPill
            label={presence ? AGENT_PRESENCE_LABEL[presence] : 'Unknown'}
            tone={presence ? AGENT_PRESENCE_TONE[presence] : 'neutral'}
          />
        );
      },
    }),
    columnHelper.accessor('readiness', {
      header: 'Readiness',
      cell: ({ getValue }) => (
        <span
          className='text-xs text-secondary-token'
          data-fleet-readiness={getValue()}
        >
          Unverified
        </span>
      ),
    }),
    columnHelper.accessor('role', {
      header: 'Lane',
      cell: ({ getValue }) => (
        <span className='max-w-48 truncate text-xs text-tertiary-token'>
          {getValue()}
        </span>
      ),
    }),
  ];
}

export interface OvieFleetAgentsWorkspaceProps {
  readonly rows: readonly FleetAgentTableRow[];
  readonly sourceStatus?: FleetAgentPresenceSnapshot['status'];
  readonly observedAt?: string | null;
}

export function OvieFleetAgentsWorkspace({
  rows,
  sourceStatus,
  observedAt,
}: OvieFleetAgentsWorkspaceProps) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(
    rows[0]?.id ?? null
  );
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [displayNames, setDisplayNames] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map(row => [row.id, row.defaultDisplayName]))
  );

  const selected = useMemo(
    () => rows.find(row => row.id === selectedId) ?? null,
    [rows, selectedId]
  );

  const displayName = selected
    ? (displayNames[selected.id] ?? selected.defaultDisplayName)
    : '';

  const onDisplayNameChange = useCallback(
    (name: string) => {
      if (!selected) return;
      setDisplayNames(current => ({ ...current, [selected.id]: name }));
    },
    [selected]
  );

  const columns = useMemo(() => buildColumns(displayNames), [displayNames]);

  const getRowClassName = useCallback(
    (row: FleetAgentTableRow) =>
      row.id === selectedId
        ? `group cursor-pointer ${rowState.selected}`
        : `group cursor-pointer ${rowState.hover}`,
    [selectedId]
  );

  const rail = useMemo(
    () => (
      <FleetAgentRail
        row={selected}
        displayName={displayName}
        onDisplayNameChange={onDisplayNameChange}
        onClose={() => setSelectedId(null)}
      />
    ),
    [displayName, onDisplayNameChange, selected]
  );
  useRegisterRightPanel(rail);

  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <AdminTableShell testId='ovie-fleet-agents-table'>
        {() => (
          <AdminDataTable
            data={[...rows]}
            columns={columns}
            minWidth='520px'
            getRowId={row => row.id}
            getRowClassName={getRowClassName}
            getRowTestId={row => `fleet-agent-row-${row.id}`}
            onRowClick={row => {
              setSelectedId(row.id);
              setFocusedIndex(rows.findIndex(entry => entry.id === row.id));
            }}
            focusedRowIndex={focusedIndex}
            onFocusedRowChange={index => {
              setFocusedIndex(index);
              setSelectedId(rows[index]?.id ?? null);
            }}
          />
        )}
      </AdminTableShell>
      <div
        className='flex flex-wrap items-center justify-between gap-2 border-t border-(--app-shell-frame-seam) px-3 py-1.5 text-2xs text-tertiary-token'
        data-testid='fleet-agent-observation'
        data-source-status={sourceStatus ?? 'unknown'}
      >
        <p>
          {sourceStatus === 'unavailable' ? (
            'Room activity could not be read.'
          ) : observedAt ? (
            <>
              Activity snapshot:{' '}
              <time dateTime={observedAt}>
                {formatTimestampUTC(observedAt)}
              </time>
              .
            </>
          ) : (
            'Room activity has not been observed.'
          )}{' '}
          Readiness has not been verified.
        </p>
        <Button variant='ghost' size='sm' onClick={() => router.refresh()}>
          {sourceStatus === 'unavailable' ? 'Retry' : 'Refresh'}
        </Button>
      </div>
    </div>
  );
}
