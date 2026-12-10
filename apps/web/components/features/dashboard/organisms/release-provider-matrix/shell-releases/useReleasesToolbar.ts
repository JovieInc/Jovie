'use client';

import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DisplayMenuDropdown } from '@/components/organisms/table';
import {
  useRegisterHeaderActions,
  useSetHeaderActions,
} from '@/contexts/HeaderActionsContext';
import { DashboardHeaderActionGroup } from '@/features/dashboard/atoms/DashboardHeaderActionGroup';
import { formatEnCountLabel } from '@/lib/utils/date-formatting';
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
      createElement(
        'span',
        { className: 'flex items-baseline gap-2' },
        'Releases',
        createElement(
          'span',
          { className: 'text-xs font-normal text-tertiary-token' },
          formatEnCountLabel(releaseCount, 'release', 'releases')
        )
      )
    );
    return () => setHeaderBadge(null);
  }, [releaseCount, setHeaderBadge]);

  const headerActions = useMemo(
    () =>
      createElement(
        DashboardHeaderActionGroup,
        null,
        createElement(DisplayMenuDropdown, {
          columnVisibility,
          onColumnVisibilityChange: handleColumnVisibilityChange,
          availableColumns: [...AVAILABLE_COLUMNS],
        }),
        createElement(NewReleaseHeaderAction, {
          canCreateManualReleases,
          isSyncing,
          onSyncSpotify,
          onCreateManual,
        })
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
