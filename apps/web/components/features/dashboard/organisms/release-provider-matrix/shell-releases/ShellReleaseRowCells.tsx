'use client';

import { PlainButton } from '@jovie/ui';
import { Clock, ExternalLink, Lock, Pause } from 'lucide-react';
import Link from 'next/link';
import { type KeyboardEvent, type MouseEvent, memo, useCallback } from 'react';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import { toast } from '@/components/feedback';
import { useTrackAudioPlayer } from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import { AgentPulse } from '@/components/shell/AgentPulse';
import { ArtworkThumb } from '@/components/shell/ArtworkThumb';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { formatStreams } from '@/lib/format-streams';
import { cn } from '@/lib/utils';
import type { ShellRowLockReason } from './ShellReleaseRow';

// Row cells split out of ShellReleaseRow to keep both files under the size cap.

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

export const ArtworkCell = memo(function ArtworkCell({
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

export const SmartLinkCell = memo(function SmartLinkCell({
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
export const WeeklyStreamsCell = memo(function WeeklyStreamsCell({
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
