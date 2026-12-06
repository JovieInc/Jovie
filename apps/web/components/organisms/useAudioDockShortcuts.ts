'use client';

// @coverage-via apps/web/components/organisms/PersistentAudioBar.focus-handoff.test.tsx
import { useEffect } from 'react';
import { isFormElement, isShellShortcutSuppressed } from '@/lib/utils/keyboard';
import type { PlaybackState } from './release-sidebar/track-audio-state';

interface AudioDockShortcuts {
  readonly canvasActive: boolean;
  readonly handleCloseLyrics: () => void;
  readonly handleOpenLyrics: () => void;
  readonly handleToggle: () => void;
  readonly hasActiveTrack: boolean;
  readonly lyricsRoute: boolean;
  readonly playbackState: Pick<
    PlaybackState,
    'duration' | 'hasLyrics' | 'hasNext' | 'hasPrevious'
  >;
  readonly playNext: () => Promise<void>;
  readonly playPrevious: () => Promise<void>;
  readonly seekBy: (seconds: number) => void;
  readonly toggleMute: () => void;
  readonly togglePlayer: () => void;
  readonly toggleWaveform: () => void;
}

export function useAudioDockShortcuts({
  canvasActive,
  handleCloseLyrics,
  handleOpenLyrics,
  handleToggle,
  hasActiveTrack,
  lyricsRoute,
  playbackState,
  playNext,
  playPrevious,
  seekBy,
  toggleMute,
  togglePlayer,
  toggleWaveform,
}: AudioDockShortcuts) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isFormElement(event.target)) return;

      const hasModifier = event.metaKey || event.ctrlKey || event.altKey;
      const plainKey = !hasModifier && !event.shiftKey;
      const key = event.key.toLowerCase();

      if (event.key === 'Escape' && lyricsRoute) {
        event.preventDefault();
        handleCloseLyrics();
        return;
      }

      if (!hasActiveTrack) return;

      if (!canvasActive && !hasModifier && !isShellShortcutSuppressed(event)) {
        if (key === 'm' && plainKey) {
          event.preventDefault();
          toggleMute();
          return;
        }

        if (key === 'arrowleft' || key === 'arrowright') {
          const forward = key === 'arrowright';
          if (event.shiftKey) {
            if (!(forward ? playbackState.hasNext : playbackState.hasPrevious))
              return;
            event.preventDefault();
            void (forward ? playNext() : playPrevious()).catch(() => {});
          } else if (playbackState.duration > 0) {
            event.preventDefault();
            seekBy(forward ? 5 : -5);
          }
          return;
        }
      }

      if (event.key === '`' && plainKey) {
        event.preventDefault();
        togglePlayer();
        return;
      }

      if (
        event.key === '\\' &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault();
        togglePlayer();
        return;
      }

      if (event.key === ' ' && plainKey) {
        // Native controls own Space activation; the global transport shortcut
        // must not swallow a focused button's click (or a link's scroll).
        if (
          event.target instanceof Element &&
          event.target.closest('button, a[href], [role="button"], summary')
        ) {
          return;
        }
        event.preventDefault();
        handleToggle();
        return;
      }

      if (key === 'w' && plainKey) {
        event.preventDefault();
        toggleWaveform();
        return;
      }

      if (key === 'l' && plainKey && playbackState.hasLyrics) {
        event.preventDefault();
        handleOpenLyrics();
      }
    }

    globalThis.addEventListener('keydown', handleKeyDown);
    return () => globalThis.removeEventListener('keydown', handleKeyDown);
  }, [
    canvasActive,
    handleCloseLyrics,
    handleOpenLyrics,
    handleToggle,
    hasActiveTrack,
    lyricsRoute,
    playbackState.duration,
    playbackState.hasLyrics,
    playbackState.hasNext,
    playbackState.hasPrevious,
    playNext,
    playPrevious,
    seekBy,
    toggleMute,
    togglePlayer,
    toggleWaveform,
  ]);
}
