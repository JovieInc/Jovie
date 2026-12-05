'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DisplayMenuDropdown } from '@/components/organisms/table';
import {
  useRegisterHeaderActions,
  useSetHeaderActions,
} from '@/contexts/HeaderActionsContext';
import { DashboardHeaderActionGroup } from '@/features/dashboard/atoms/DashboardHeaderActionGroup';
import { NewReleaseHeaderAction } from '../NewReleaseHeaderAction';
import type { ShellReleaseColumn } from './ShellReleaseRow';

const AVAILABLE_COLUMNS = [
  { id: 'status', label: 'Status' },
  { id: 'clicks', label: 'Clicks' },
  { id: 'released', label: 'Released' },
] as const;

/**
 * One toolbar row for the releases view: title with count badge (shell
 * breadcrumb), Display column menu, and New release as the only primary
 * action. Owns the Display menu's column visibility state.
 */
export function useReleasesToolbar({
  releaseCount,
  canCreateManualReleases,
  isSyncing,
  onSyncSpotify,
  onCreateManual,
}: {
  readonly releaseCount: number;
  readonly canCreateManualReleases: boolean;
  readonly isSyncing: boolean;
  readonly onSyncSpotify: () => void;
  readonly onCreateManual: () => void;
}) {
  const [hiddenColumns, setHiddenColumns] = useState<
    ReadonlySet<ShellReleaseColumn>
  >(() => new Set());
  const columnVisibility = useMemo(
    () => ({
      status: !hiddenColumns.has('status'),
      clicks: !hiddenColumns.has('clicks'),
      released: !hiddenColumns.has('released'),
    }),
    [hiddenColumns]
  );
  const handleColumnVisibilityChange = useCallback(
    (columnId: string, visible: boolean) => {
      setHiddenColumns(prev => {
        const next = new Set(prev);
        if (visible) next.delete(columnId as ShellReleaseColumn);
        else next.add(columnId as ShellReleaseColumn);
        return next;
      });
    },
    []
  );

  const { setHeaderBadge } = useSetHeaderActions();
  useEffect(() => {
    setHeaderBadge(
      <span className='flex items-baseline gap-2'>
        Releases
        <span className='text-xs font-normal text-tertiary-token'>
          {releaseCount} {releaseCount === 1 ? 'release' : 'releases'}
        </span>
      </span>
    );
    return () => setHeaderBadge(null);
  }, [releaseCount, setHeaderBadge]);

  const headerActions = useMemo(
    () => (
      <DashboardHeaderActionGroup>
        <DisplayMenuDropdown
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={handleColumnVisibilityChange}
          availableColumns={[...AVAILABLE_COLUMNS]}
        />
        <NewReleaseHeaderAction
          canCreateManualReleases={canCreateManualReleases}
          isSyncing={isSyncing}
          onSyncSpotify={onSyncSpotify}
          onCreateManual={onCreateManual}
        />
      </DashboardHeaderActionGroup>
    ),
    [
      canCreateManualReleases,
      columnVisibility,
      handleColumnVisibilityChange,
      isSyncing,
      onCreateManual,
      onSyncSpotify,
    ]
  );
  useRegisterHeaderActions(headerActions);

  return { hiddenColumns };
}
