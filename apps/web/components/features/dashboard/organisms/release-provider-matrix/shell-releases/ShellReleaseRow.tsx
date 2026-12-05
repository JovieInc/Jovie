'use client';

// @coverage-via apps/web/tests/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.test.tsx

import { PlainButton } from '@jovie/ui';
import { QueryClientContext } from '@tanstack/react-query';
import { Clock, ExternalLink, Lock, Pause } from 'lucide-react';
import Link from 'next/link';
import {
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import type { TableActionMenuItem } from '@/components/atoms/table-action-menu/types';
import { toast } from '@/components/feedback';
import { useTrackAudioPlayer } from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import {
  contextualAction,
  ShellListRowFrame,
  TableRowOverflowTrigger,
} from '@/components/organisms/table';
import { AgentPulse } from '@/components/shell/AgentPulse';
import { ArtworkThumb } from '@/components/shell/ArtworkThumb';
import { DropDateChip } from '@/components/shell/DropDateChip';
import { DspAvatarStack } from '@/components/shell/DspAvatarStack';
import {
  EntityHoverLink,
  type EntityPopoverData,
} from '@/components/shell/EntityPopover';
import { StatusBadge } from '@/components/shell/StatusBadge';
import { TypeBadge } from '@/components/shell/TypeBadge';
import { formatReleaseArtistLine } from '@/lib/discography/formatting';
import type { ReleaseType, ReleaseViewModel } from '@/lib/discography/types';
import { dropDateMeta } from '@/lib/format-drop-date';
import { formatStreams } from '@/lib/format-streams';
import { prefetchReleaseTracks } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { releaseStatusToShell, releaseToDspItems } from './release-adapters';

export type ShellRowLockReason = 'scheduled' | 'cap' | null;

/**
 * In-flight agent state for a release row, mirroring the experiment's
 * inline "Syncing artwork…" affordance. Driven by real production signals
 * (the parent's `refreshingReleaseId` / ISRC rescan), not mock data.
 */
export type ShellReleaseSyncStatus = 'refreshing' | 'rescanning-isrc' | null;

const SHELL_RELEASE_SYNC_LABEL: Record<
  NonNullable<ShellReleaseSyncStatus>,
  string
> = {
  refreshing: 'Syncing…',
  'rescanning-isrc': 'Rescanning ISRC…',
};

/**
 * Short, capitalized release-type label for the inline `TypeBadge`. Mirrors
 * the canonical labels used in the release filter/add surfaces so the row
 * agrees with the rest of the releases experience.
 */
const RELEASE_TYPE_BADGE_LABEL: Record<ReleaseType, string> = {
  single: 'Single',
  ep: 'EP',
  album: 'Album',
  compilation: 'Comp',
  live: 'Live',
  mixtape: 'Mixtape',
  music_video: 'Video',
  other: 'Other',
};
export const shellReleaseRowTypography = {
  // min-h-6 keeps the title target at the 24px WCAG 2.5.8 floor inside the
  // dense h-8 row (axe target-size is enabled at WCAG 2.2 AA and cannot be
  // allowlisted); items-center on the hover link keeps the glyphs centered.
  titleClassName:
    'truncate text-app font-caption text-primary-token leading-[1.2] min-h-6',
  subtitleClassName: 'truncate text-2xs text-tertiary-token leading-[1.3]',
} as const;

// ── Subcomponents ─────────────────────────────────────────────────────────────

function useArtworkPlayback(release: ReleaseViewModel) {
  const { playbackState, toggleTrack } = useTrackAudioPlayer();
  const previewUrl = release.previewUrl ?? null;
  const isActiveTrack = playbackState.activeTrackId === release.id;
  const isTrackPlaying = isActiveTrack && playbackState.isPlaying;
  const primaryArtist = release.artistNames?.[0];

  const handleTogglePlayback = useCallback(
    (e: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => {
      e.stopPropagation();

      if (isActiveTrack) {
        toggleTrack({ id: release.id, title: release.title }).catch(() => {
          toast.error('Unable to control playback right now');
        });
        return;
      }

      if (!previewUrl) return;

      toggleTrack({
        id: release.id,
        title: release.title,
        audioUrl: previewUrl,
        isrc: release.primaryIsrc ?? null,
        releaseId: release.id,
        releaseTitle: release.title,
        artistName: primaryArtist,
        artworkUrl: release.artworkUrl,
        hasLyrics: Boolean(release.lyrics?.trim()),
      }).catch(() => {
        toast.error('Unable to play preview');
      });
    },
    [
      isActiveTrack,
      previewUrl,
      primaryArtist,
      release.artworkUrl,
      release.id,
      release.lyrics,
      release.primaryIsrc,
      release.title,
      toggleTrack,
    ]
  );

  return { previewUrl, isActiveTrack, isTrackPlaying, handleTogglePlayback };
}

const ArtworkCell = memo(function ArtworkCell({
  release,
  isSyncing,
  isStatic,
}: {
  readonly release: ReleaseViewModel;
  readonly isSyncing: boolean;
  readonly isStatic: boolean;
}) {
  const { previewUrl, isTrackPlaying, handleTogglePlayback } =
    useArtworkPlayback(release);
  const hasPreview = Boolean(previewUrl) && !isStatic;

  return (
    <div className='relative shrink-0'>
      <ArtworkThumb
        src={release.artworkUrl ?? ''}
        title={release.title}
        size={20}
      />
      {isSyncing ? <AgentPulse className='rounded-sm' /> : null}
      {hasPreview ? (
        <PlainButton
          onClick={handleTogglePlayback}
          onKeyDown={e => e.stopPropagation()}
          aria-label={
            isTrackPlaying ? `Pause ${release.title}` : `Play ${release.title}`
          }
          aria-pressed={isTrackPlaying}
          data-testid={`shell-release-play-${release.id}`}
          className={cn(
            // Always renders white-on-black scrim in both themes — pair the
            // light/dark utilities so the play glyph stays legible on the
            // `bg-ink-on-media/50` overlay (satisfies no-hardcoded-theme-colors).
            'absolute inset-0 grid place-items-center rounded-sm bg-ink-on-media/50 text-on-media transition-opacity duration-subtle ease-subtle focus-visible:outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/55',
            isTrackPlaying
              ? 'opacity-100'
              : 'opacity-0 group-hover/row:opacity-100'
          )}
        >
          {isTrackPlaying ? (
            <Pause
              className='h-3.5 w-3.5'
              strokeWidth={2.5}
              fill='currentColor'
              aria-hidden='true'
            />
          ) : (
            <PlayIcon
              size={14}
              strokeWidth={2.5}
              fill='currentColor'
              aria-hidden='true'
            />
          )}
        </PlainButton>
      ) : null}
    </div>
  );
});

const SmartLinkCell = memo(function SmartLinkCell({
  release,
  smartLinkLockReason,
  smartLinkPath,
  isStatic,
}: {
  readonly release: ReleaseViewModel;
  readonly smartLinkLockReason: ShellRowLockReason;
  readonly smartLinkPath: string;
  readonly isStatic: boolean;
}) {
  const isLocked = smartLinkLockReason !== null;

  if (isStatic) {
    // Capture rows show the smart-link glyph but never navigate.
    return (
      <span
        aria-hidden='true'
        className='shrink-0 h-7 w-7 rounded-full grid place-items-center text-quaternary-token'
      >
        <ExternalLink className='h-3.5 w-3.5' strokeWidth={2.25} />
      </span>
    );
  }
  const isScheduled = smartLinkLockReason === 'scheduled';

  if (isLocked) {
    return (
      <span
        role='img'
        aria-label={
          isScheduled
            ? `Scheduled smart link (Pro) for ${release.title}`
            : `Smart link locked (Pro) for ${release.title}`
        }
        title={
          isScheduled
            ? 'Pre-release smart link requires Pro'
            : 'Smart link locked — upgrade for more'
        }
        data-shell-release-smart-link-locked='true'
        data-shell-release-smart-link-lock-reason={smartLinkLockReason}
        className='shrink-0 h-7 w-7 rounded-full grid place-items-center text-quaternary-token cursor-not-allowed'
      >
        {isScheduled ? (
          <Clock
            className='h-3.5 w-3.5'
            strokeWidth={2.25}
            aria-hidden='true'
          />
        ) : (
          <Lock className='h-3.5 w-3.5' strokeWidth={2.25} aria-hidden='true' />
        )}
      </span>
    );
  }

  return (
    <Link
      href={smartLinkPath}
      prefetch={false}
      target='_blank'
      rel='noreferrer'
      onClick={e => e.stopPropagation()}
      title={`Open smart link · ${smartLinkPath}`}
      aria-label={`Open smart link for ${release.title}`}
      className='shrink-0 h-7 w-7 rounded-full grid place-items-center text-quaternary-token hover:text-primary-token hover:bg-surface-2/70 transition-colors duration-subtle ease-subtle'
    >
      <ExternalLink className='h-3.5 w-3.5' strokeWidth={2.25} />
    </Link>
  );
});

/**
 * Weekly performance metric for the release row — smart-link click-throughs
 * from the trailing 7 days (canonical analytics metrics layer). Renders an
 * em dash when the release has no recorded weekly data, so rows without
 * analytics stay quiet instead of showing a noisy zero.
 */
const WeeklyStreamsCell = memo(function WeeklyStreamsCell({
  weeklyStreams,
}: {
  readonly weeklyStreams: number | null | undefined;
}) {
  const hasData = typeof weeklyStreams === 'number' && weeklyStreams > 0;

  return (
    <div
      className='hidden w-20 shrink-0 justify-end @4xl:inline-flex'
      title={
        hasData
          ? `${weeklyStreams.toLocaleString()} smart-link clicks this week`
          : 'No weekly activity recorded yet'
      }
      data-testid='shell-release-weekly-streams'
    >
      {hasData ? (
        <span className='whitespace-nowrap text-2xs tabular-nums text-tertiary-token'>
          {formatStreams(weeklyStreams)}
          <span className='text-quaternary-token'> / wk</span>
        </span>
      ) : (
        <span className='text-2xs text-quaternary-token'>—</span>
      )}
    </div>
  );
});

// ── Main row component ─────────────────────────────────────────────────────────

/**
 * Linear-style release row for the canonical production path. Replaces the legacy
 * provider-matrix cells with: artwork (+ agent pulse when syncing) + title
 * + type badge + artists (+ inline sync status) + status + drop date +
 * DSP avatar stack + smart link + more menu.
 *
 * The outer row is a `role="listitem"` inside the parent `role="list"`
 * (ShellReleasesView). It deliberately is NOT a `role="option"`: an
 * option's children must be presentational (axe nested-interactive), but
 * this row legitimately owns per-cell controls (play preview, title hover
 * link, smart link, actions menu). The row stays the click + keyboard
 * target; inner interactive elements stop propagation so they don't
 * double-fire selection — the standard pattern across shell-v1.
 */
export const ShellReleaseRow = memo(function ShellReleaseRow({
  release,
  isSelected,
  onSelect,
  actionMenuItems,
  smartLinkLockReason = null,
  syncStatus = null,
  staticCapture = false,
  ...hostProps
}: {
  readonly release: ReleaseViewModel;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
  readonly actionMenuItems?: TableActionMenuItem[];
  readonly smartLinkLockReason?: ShellRowLockReason;
  /**
   * In-flight agent state for this release (refresh / ISRC rescan). When set,
   * the artwork shows an `AgentPulse` and the artist line appends a status
   * label. Degrades to nothing when `null` (the common idle case).
   */
  readonly syncStatus?: ShellReleaseSyncStatus;
  /**
   * Hero capture: the row only reports pointer hover (mouse/pen) and keyboard
   * focus through `onSelect`. Clicks, Enter/Space, links, previews and the
   * title popover are inert.
   */
  readonly staticCapture?: boolean;
} & Omit<
  ComponentPropsWithoutRef<'li'>,
  | 'children'
  | 'className'
  | 'onClick'
  | 'onKeyDown'
  | 'onPointerEnter'
  | 'onFocus'
  | 'aria-label'
  | 'role'
  | 'tabIndex'
>) {
  const dspItems = useMemo(() => releaseToDspItems(release), [release]);
  const dropMeta = useMemo(
    () => (release.releaseDate ? dropDateMeta(release.releaseDate) : null),
    [release.releaseDate]
  );
  const status = releaseStatusToShell(release.status);
  const artistLabel = formatReleaseArtistLine(release.artistNames) ?? '';
  const typeLabel = RELEASE_TYPE_BADGE_LABEL[release.releaseType] ?? 'Single';
  const syncLabel = syncStatus ? SHELL_RELEASE_SYNC_LABEL[syncStatus] : null;
  const smartLinkPath = release.smartLinkPath || `/${release.slug}`;
  const { playbackState } = useTrackAudioPlayer();
  // Optional context: rows also render in stories/tests without a
  // QueryClientProvider, where intent prefetch must simply no-op.
  const queryClient = useContext(QueryClientContext);

  /**
   * Genuine row intent → warm the release's track list so opening the detail
   * sidebar does not waterfall `useReleaseTracksQuery` behind the drawer
   * mount. Scoped to releases with tracks; TanStack dedupes repeat intent
   * while data is fresh, so sweeping rows cannot storm. Touch entry never
   * fires intent — selection still works without it.
   */
  const handleIntent = useCallback(() => {
    if (!queryClient || release.totalTracks <= 0) return;
    void prefetchReleaseTracks(queryClient, release.id);
  }, [queryClient, release.id, release.totalTracks]);
  const isActiveTrack = playbackState.activeTrackId === release.id;
  const [actionsOpen, setActionsOpen] = useState(false);

  const releaseEntity: EntityPopoverData = {
    kind: 'release',
    id: release.id,
    label: release.title,
    thumbnail: release.artworkUrl,
    artist: artistLabel || undefined,
    releaseType: release.releaseType,
    releaseDate: release.releaseDate,
    totalTracks: release.totalTracks > 0 ? release.totalTracks : undefined,
    durationSec: release.totalDurationMs
      ? Math.floor(release.totalDurationMs / 1000)
      : undefined,
    status: release.status,
  };

  function handleKeyDown(e: KeyboardEvent<HTMLLIElement>) {
    if (staticCapture) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  }

  return (
    <ShellListRowFrame
      as='li'
      // The row IS the list item (implicit listitem): axe's `list` rule
      // rejects suppressed-role wrapper children of a ul, and any wrapper
      // element breaks the singular listitem queries the shell lists rely
      // on. `listitem` is name-from-author, so keep the explicit accessible
      // name for role-based queries and screen-reader item navigation.
      {...hostProps}
      aria-label={release.title}
      tabIndex={0}
      onClick={staticCapture ? undefined : onSelect}
      onKeyDown={handleKeyDown}
      onPointerEnter={
        staticCapture
          ? e => {
              if (e.pointerType !== 'touch') onSelect();
            }
          : handleIntent
      }
      onFocus={staticCapture ? onSelect : handleIntent}
      data-shell-release-row
      data-release-id={release.id}
      data-release-active={isActiveTrack ? 'true' : undefined}
      chrome='shell'
      density='dense'
      isSelected={isSelected}
      interactive
      className='group/row flex h-8 items-center gap-2 overflow-hidden px-3'
    >
      <ArtworkCell
        release={release}
        isSyncing={syncLabel !== null}
        isStatic={staticCapture}
      />

      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 items-center gap-1.5'>
          {staticCapture ? (
            <span
              className={cn(
                shellReleaseRowTypography.titleClassName,
                'inline-flex min-w-0 items-center'
              )}
            >
              <span className='min-w-0 truncate'>{release.title}</span>
            </span>
          ) : (
            <EntityHoverLink
              entity={releaseEntity}
              className={cn(
                shellReleaseRowTypography.titleClassName,
                'inline-flex min-w-0 hover:no-underline'
              )}
            >
              <span className='min-w-0 truncate'>{release.title}</span>
            </EntityHoverLink>
          )}
          <TypeBadge label={typeLabel} />
          {artistLabel ? (
            <>
              <span
                aria-hidden='true'
                className='shrink-0 text-2xs text-quaternary-token'
              >
                ·
              </span>
              <span
                className={cn(
                  shellReleaseRowTypography.subtitleClassName,
                  'min-w-0 shrink-9999'
                )}
              >
                {artistLabel}
              </span>
            </>
          ) : null}
          {syncLabel ? (
            <span className='inline-flex shrink-0 items-center text-2xs text-accent-blue'>
              <span aria-hidden='true' className='mr-1 text-quaternary-token'>
                ·
              </span>
              <span className='whitespace-nowrap'>{syncLabel}</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className='hidden w-24 shrink-0 justify-start @lg:inline-flex'>
        <StatusBadge status={status} />
      </div>

      {dropMeta ? (
        <div className='hidden w-28 shrink-0 justify-start @2xl:inline-flex'>
          <DropDateChip tone={dropMeta.tone} label={dropMeta.label} />
        </div>
      ) : (
        <span className='hidden w-28 shrink-0 @2xl:block' aria-hidden='true' />
      )}

      <WeeklyStreamsCell weeklyStreams={release.weeklyStreams} />

      <div className='hidden w-24 shrink-0 justify-start @3xl:inline-flex'>
        <DspAvatarStack dsps={dspItems} maxVisible={3} />
      </div>

      <SmartLinkCell
        release={release}
        smartLinkLockReason={smartLinkLockReason}
        smartLinkPath={smartLinkPath}
        isStatic={staticCapture}
      />

      {actionMenuItems && actionMenuItems.length > 0 ? (
        <div
          className={cn('h-7 w-7 shrink-0', contextualAction.slot)}
          data-menu-open={actionsOpen || undefined}
          data-testid='shell-release-row-actions'
        >
          <TableActionMenu
            items={actionMenuItems}
            trigger='custom'
            align='end'
            open={actionsOpen}
            onOpenChange={setActionsOpen}
          >
            <TableRowOverflowTrigger
              ariaLabel={`Release actions for ${release.title}`}
            />
          </TableActionMenu>
        </div>
      ) : null}
    </ShellListRowFrame>
  );
});
