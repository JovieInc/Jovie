'use client';

import { memo, useMemo } from 'react';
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
import { formatStreams } from '@/lib/format-streams';
import { cn } from '@/lib/utils';
import { ReleaseClicksSparkline } from './ReleaseClicksSparkline';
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

/**
 * Weekly performance metric for the release row — smart-link click-throughs
 * from the trailing 7 days (canonical analytics metrics layer). Renders
 * nothing inside its fixed-width slot when the release has no recorded weekly
 * data, so the list never shows a column of dashes or noisy zeros.
 */
export const WeeklyStreamsCell = memo(function WeeklyStreamsCell({
  weeklyStreams,
  series,
}: {
  readonly weeklyStreams: number | null | undefined;
  readonly series: readonly number[] | null | undefined;
}) {
  const hasData = typeof weeklyStreams === 'number' && weeklyStreams > 0;

  return (
    <div
      className='hidden w-40 shrink-0 items-center justify-end gap-2 @2xl:inline-flex'
      title={
        hasData
          ? `${weeklyStreams.toLocaleString()} smart-link clicks this week`
          : 'No weekly activity recorded yet'
      }
      data-testid='shell-release-weekly-streams'
    >
      {hasData ? (
        <>
          <span className='whitespace-nowrap text-app tabular-nums text-primary-token'>
            {formatStreams(weeklyStreams)}
            <span className='text-2xs text-quaternary-token'>/wk</span>
          </span>
          <span className='inline-flex w-16 justify-end'>
            <ReleaseClicksSparkline series={series} />
          </span>
        </>
      ) : null}
    </div>
  );
});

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
