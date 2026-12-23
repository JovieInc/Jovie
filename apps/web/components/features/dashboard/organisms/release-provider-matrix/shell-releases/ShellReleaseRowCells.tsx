'use client';

import { useMemo } from 'react';
import {
  StatusCell,
  type StatusCellTone,
} from '@/components/organisms/table/cells/StatusCell';
import {
  type DropDateTone,
  normalizeDropDateLabel,
} from '@/components/shell/DropDateChip';
import {
  type ReleaseStatus,
  STATUS_CHIP,
} from '@/components/shell/StatusBadge';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { cn } from '@/lib/utils';
import type { ShellReleaseColumn } from './ShellReleaseRow';

const RELEASE_STATUS_TONE: Record<ReleaseStatus, StatusCellTone> = {
  live: 'positive',
  scheduled: 'attention',
  announced: 'info',
  draft: 'neutral',
  hidden: 'neutral',
};

/**
 * A live release is the normal case, so the row says nothing about it. Status
 * shows only when it isn't normal: upcoming, draft, announced or hidden.
 */
export function isShellReleaseStatusNotable(status: ReleaseStatus): boolean {
  return status !== 'live';
}

/** Quiet release status: the kit's dot plus text, never a pill. */
export function ShellReleaseStatusCell({
  status,
}: {
  readonly status: ReleaseStatus;
}) {
  const cfg = STATUS_CHIP[status];
  return (
    <span title={cfg.tooltip}>
      <StatusCell tone={RELEASE_STATUS_TONE[status]}>{cfg.label}</StatusCell>
    </span>
  );
}

/** Release date as plain meta text; imminent drops keep the accent text. */
export function ShellReleaseDateText({
  label,
  tone,
}: {
  readonly label: string;
  readonly tone: DropDateTone;
}) {
  return (
    <span
      className={cn(
        'whitespace-nowrap text-app tabular-nums',
        tone === 'soon' ? 'text-accent-text' : 'text-tertiary-token'
      )}
      data-testid='shell-release-date'
    >
      {normalizeDropDateLabel(label)}
    </span>
  );
}

function releaseHasWeeklyClicks(release: ReleaseViewModel): boolean {
  return typeof release.weeklyStreams === 'number' && release.weeklyStreams > 0;
}

/**
 * Adds `clicks` to the Display menu's hidden set while no loaded release has
 * clicks, so the list never shows a column of dashes.
 */
export function useShellReleaseHiddenColumns(
  releases: readonly ReleaseViewModel[],
  menuHiddenColumns: ReadonlySet<ShellReleaseColumn>
): ReadonlySet<ShellReleaseColumn> {
  const anyReleaseHasClicks = useMemo(
    () => releases.some(releaseHasWeeklyClicks),
    [releases]
  );
  return useMemo(() => {
    if (anyReleaseHasClicks || menuHiddenColumns.has('clicks')) {
      return menuHiddenColumns;
    }
    return new Set<ShellReleaseColumn>([...menuHiddenColumns, 'clicks']);
  }, [anyReleaseHasClicks, menuHiddenColumns]);
}
