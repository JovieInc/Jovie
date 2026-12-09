'use client';

// @coverage-via apps/web/tests/components/features/release/ReleaseAudioAssetPanel.test.tsx

import { Button, IconButton } from '@jovie/ui';
import { Loader2, Pause, RotateCcw } from 'lucide-react';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import {
  pausePlaybackForInterruption,
  resumePlaybackAfterInterruption,
  useTrackAudioPlayer,
} from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import {
  type AudioPreviewFailureReason,
  decodeWaveformPeaks,
  isAudioPreviewError,
} from '@/lib/audio/decode-waveform-peaks';
import {
  type AudioSnippet,
  createDefaultSnippet,
  formatSnippetRange,
  normalizeSnippet,
} from '@/lib/audio/snippet';
import { formatTime } from '@/lib/format-time';
import { cn } from '@/lib/utils';
import { logger } from '@/lib/utils/logger';
import {
  msFromClientX,
  peaksToPath,
  percentFromMs,
  WAVEFORM_HEIGHT,
  WAVEFORM_WIDTH,
} from './audio-waveform-geometry';

type TrimHandle = 'start' | 'end';

export const PREVIEW_FAILURE_COPY: Record<
  AudioPreviewFailureReason,
  { readonly title: string; readonly hint: string }
> = {
  network: {
    title: 'Audio preview unavailable',
    hint: 'The file is still attached — the preview could not be loaded. Check your connection and try again.',
  },
  unavailable: {
    title: 'Audio preview unavailable',
    hint: 'The file is still attached — the preview could not be loaded.',
  },
  permission: {
    title: 'Preview not permitted',
    hint: 'Your session does not have access to this file.',
  },
  removed: {
    title: 'File no longer available',
    hint: 'The source file was removed. Upload a new file to restore the preview.',
  },
  unsupported: {
    title: 'Preview not supported',
    hint: 'This file cannot be previewed here.',
  },
};

export interface AudioWaveformEditorProps {
  readonly audioUrl: string;
  readonly durationMs?: number | null;
  readonly initialSnippet?: AudioSnippet | null;
  readonly onSaveSnippet?: (snippet: AudioSnippet) => Promise<void>;
  readonly disabled?: boolean;
}

export function AudioWaveformEditor({
  audioUrl,
  durationMs,
  initialSnippet,
  onSaveSnippet,
  disabled = false,
}: AudioWaveformEditorProps) {
  const uid = useId().replace(/:/g, '-');
  const waveformRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dragRef = useRef<TrimHandle | null>(null);
  const holdsGlobalFocusRef = useRef(false);
  const { playbackState: globalPlayback } = useTrackAudioPlayer();

  const [peaks, setPeaks] = useState<readonly number[]>([]);
  const [resolvedDurationMs, setResolvedDurationMs] = useState(durationMs ?? 0);
  const [isLoading, setIsLoading] = useState(true);
  const [previewError, setPreviewError] =
    useState<AudioPreviewFailureReason | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [snippet, setSnippet] = useState<AudioSnippet | null>(
    initialSnippet ?? null
  );
  const [isSaving, setIsSaving] = useState(false);

  const activeDurationMs = resolvedDurationMs > 0 ? resolvedDurationMs : 0;
  const waveformPath = useMemo(() => peaksToPath(peaks), [peaks]);
  const playheadPercent = percentFromMs(currentTimeMs, activeDurationMs);
  const snippetStartPercent = snippet
    ? percentFromMs(snippet.startMs, activeDurationMs)
    : 0;
  const snippetEndPercent = snippet
    ? percentFromMs(snippet.endMs, activeDurationMs)
    : 100;

  useEffect(() => {
    setSnippet(initialSnippet ?? null);
  }, [initialSnippet]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setPreviewError(null);

    decodeWaveformPeaks(audioUrl)
      .then(result => {
        if (cancelled) return;
        setPeaks(result.peaks);
        setResolvedDurationMs(durationMs ?? result.durationMs);
        setSnippet(current => {
          if (current) return current;
          return createDefaultSnippet(durationMs ?? result.durationMs);
        });
      })
      .catch(error => {
        if (cancelled) return;
        const reason = isAudioPreviewError(error)
          ? error.reason
          : 'unavailable';
        const status = isAudioPreviewError(error) ? error.status : undefined;
        logger.warn('audio preview failed', { reason, status });
        setPreviewError(reason);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [audioUrl, durationMs, reloadKey]);

  useEffect(() => {
    const audio = new Audio(audioUrl);
    audio.preload = 'metadata';
    audioRef.current = audio;

    const releaseGlobalFocus = () => {
      if (!holdsGlobalFocusRef.current) return;
      holdsGlobalFocusRef.current = false;
      resumePlaybackAfterInterruption();
    };

    const handleTimeUpdate = () => {
      setCurrentTimeMs(Math.round(audio.currentTime * 1000));
      if (!snippet) return;
      if (audio.currentTime * 1000 >= snippet.endMs) {
        audio.pause();
        audio.currentTime = snippet.startMs / 1000;
        setIsPlaying(false);
        releaseGlobalFocus();
      }
    };
    const handleEnded = () => {
      setIsPlaying(false);
      releaseGlobalFocus();
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);

    return () => {
      try {
        audio.pause();
      } catch {
        // jsdom throws Not implemented for HTMLMediaElement.pause
      }
      audio.src = '';
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audioRef.current = null;
      releaseGlobalFocus();
    };
  }, [audioUrl, snippet, reloadKey]);

  useEffect(() => {
    if (!globalPlayback.isPlaying) return;
    const audio = audioRef.current;
    if (!audio || audio.paused) return;
    audio.pause();
    setIsPlaying(false);
    if (holdsGlobalFocusRef.current) {
      holdsGlobalFocusRef.current = false;
      resumePlaybackAfterInterruption();
    }
  }, [globalPlayback.isPlaying, globalPlayback.activeTrackId]);

  const seekTo = useCallback(
    (nextMs: number) => {
      const audio = audioRef.current;
      if (!audio || activeDurationMs <= 0) return;
      const clamped = Math.max(0, Math.min(nextMs, activeDurationMs));
      audio.currentTime = clamped / 1000;
      setCurrentTimeMs(clamped);
    },
    [activeDurationMs]
  );

  const handleTogglePlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      if (holdsGlobalFocusRef.current) {
        holdsGlobalFocusRef.current = false;
        resumePlaybackAfterInterruption();
      }
      return;
    }

    if (snippet) {
      if (
        audio.currentTime * 1000 < snippet.startMs ||
        audio.currentTime * 1000 >= snippet.endMs
      ) {
        audio.currentTime = snippet.startMs / 1000;
      }
    }

    if (!holdsGlobalFocusRef.current) {
      pausePlaybackForInterruption();
      holdsGlobalFocusRef.current = true;
    }

    try {
      await audio.play();
    } catch {
      setIsPlaying(false);
      if (holdsGlobalFocusRef.current) {
        holdsGlobalFocusRef.current = false;
        resumePlaybackAfterInterruption();
      }
    }
  }, [isPlaying, snippet]);

  const updateSnippetHandle = useCallback(
    (handle: TrimHandle, nextMs: number) => {
      if (!snippet || activeDurationMs <= 0) return;

      const candidate =
        handle === 'start'
          ? { startMs: nextMs, endMs: snippet.endMs }
          : { startMs: snippet.startMs, endMs: nextMs };

      const normalized = normalizeSnippet(candidate, activeDurationMs);
      if (normalized) setSnippet(normalized);
    },
    [activeDurationMs, snippet]
  );

  const handleWaveformPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || activeDurationMs <= 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      seekTo(msFromClientX(event.clientX, rect, activeDurationMs));
    },
    [activeDurationMs, disabled, seekTo]
  );

  const handleHandlePointerDown = useCallback(
    (handle: TrimHandle) => (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (disabled) return;
      event.stopPropagation();
      dragRef.current = handle;
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [disabled]
  );

  const handleHandlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const dragHandle = dragRef.current;
      const container = waveformRef.current;
      if (!dragHandle || !container || activeDurationMs <= 0) return;

      const rect = container.getBoundingClientRect();
      updateSnippetHandle(
        dragHandle,
        msFromClientX(event.clientX, rect, activeDurationMs)
      );
    },
    [activeDurationMs, updateSnippetHandle]
  );

  const handleHandlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const handleSaveSnippet = useCallback(async () => {
    if (!snippet || !onSaveSnippet) return;
    const normalized = normalizeSnippet(snippet, activeDurationMs);
    if (!normalized) return;

    setIsSaving(true);
    try {
      await onSaveSnippet(normalized);
      setSnippet(normalized);
    } finally {
      setIsSaving(false);
    }
  }, [activeDurationMs, onSaveSnippet, snippet]);

  const handleRetryPreview = useCallback(() => {
    setPreviewError(null);
    setIsLoading(true);
    setReloadKey(key => key + 1);
  }, []);

  if (previewError) {
    const copy = PREVIEW_FAILURE_COPY[previewError];
    return (
      <div
        className='rounded-lg border border-subtle bg-surface-0 px-3 py-3'
        data-testid='audio-preview-unavailable'
        data-failure-reason={previewError}
      >
        <p className='text-xs font-medium text-primary-token'>{copy.title}</p>
        <p className='mt-0.5 text-2xs leading-4 text-tertiary-token'>
          {copy.hint}
        </p>
        {previewError === 'network' || previewError === 'unavailable' ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={handleRetryPreview}
            disabled={disabled}
            className='mt-2'
            data-testid='audio-preview-retry'
          >
            <RotateCcw className='mr-1.5 h-3 w-3' aria-hidden='true' />
            Retry Preview
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className='space-y-3' data-testid='audio-waveform-editor'>
      <div className='flex items-center justify-between gap-2'>
        <IconButton
          variant='surface'
          size='md'
          onClick={() => {
            handleTogglePlayback().catch(() => {});
          }}
          disabled={disabled || isLoading || activeDurationMs <= 0}
          aria-label={
            isPlaying ? 'Pause waveform preview' : 'Play waveform preview'
          }
        >
          {isPlaying ? (
            <Pause className='h-3.5 w-3.5' strokeWidth={2.5} />
          ) : (
            <PlayIcon size={14} strokeWidth={2.5} />
          )}
        </IconButton>
        <div className='min-w-0 text-right text-2xs text-tertiary-token tabular-nums'>
          <span>{formatTime(currentTimeMs / 1000)}</span>
          <span className='mx-1 text-quaternary-token'>/</span>
          <span>{formatTime(activeDurationMs / 1000)}</span>
        </div>
      </div>

      <div
        ref={waveformRef}
        className={cn(
          'relative h-14 overflow-hidden rounded-lg border border-subtle bg-surface-0',
          disabled ? 'pointer-events-none opacity-60' : 'cursor-pointer'
        )}
        onPointerDown={handleWaveformPointerDown}
        data-testid='audio-waveform-surface'
      >
        {isLoading ? (
          <div className='flex h-full items-center justify-center'>
            <Loader2
              className='h-4 w-4 animate-spin text-tertiary-token motion-reduce:animate-none'
              aria-hidden='true'
            />
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${WAVEFORM_WIDTH} ${WAVEFORM_HEIGHT}`}
              preserveAspectRatio='none'
              className='h-full w-full'
              aria-hidden='true'
            >
              <defs>
                <linearGradient
                  id={`wave-fill-${uid}`}
                  x1='0%'
                  y1='0%'
                  x2='100%'
                  y2='0%'
                >
                  <stop
                    offset='0%'
                    stopColor='var(--color-accent-purple)'
                    stopOpacity={0.85}
                  />
                  <stop
                    offset='55%'
                    stopColor='var(--color-accent-pink)'
                    stopOpacity={0.85}
                  />
                  <stop
                    offset='100%'
                    stopColor='var(--color-accent-blue)'
                    stopOpacity={0.85}
                  />
                </linearGradient>
                <clipPath id={`wave-played-${uid}`}>
                  <rect
                    x='0'
                    y='0'
                    width={(WAVEFORM_WIDTH * playheadPercent) / 100}
                    height={WAVEFORM_HEIGHT}
                  />
                </clipPath>
              </defs>
              <path
                d={waveformPath}
                fill='var(--color-text-tertiary-token)'
                fillOpacity={0.35}
              />
              <path
                d={waveformPath}
                fill={`url(#wave-fill-${uid})`}
                clipPath={`url(#wave-played-${uid})`}
              />
            </svg>

            {snippet ? (
              <>
                <div
                  className='pointer-events-none absolute inset-y-0 bg-accent-blue/10'
                  style={{
                    left: `${snippetStartPercent}%`,
                    right: `${100 - snippetEndPercent}%`,
                  }}
                />
                <Button
                  type='button'
                  variant='secondary'
                  size='icon-xs'
                  aria-label='Adjust Snippet Start'
                  onPointerDown={handleHandlePointerDown('start')}
                  onPointerMove={handleHandlePointerMove}
                  onPointerUp={handleHandlePointerUp}
                  className='absolute top-1 bottom-1 z-10 w-2 -translate-x-1/2'
                  style={{ left: `${snippetStartPercent}%` }}
                />
                <Button
                  type='button'
                  variant='secondary'
                  size='icon-xs'
                  aria-label='Adjust Snippet End'
                  onPointerDown={handleHandlePointerDown('end')}
                  onPointerMove={handleHandlePointerMove}
                  onPointerUp={handleHandlePointerUp}
                  className='absolute top-1 bottom-1 z-10 w-2 -translate-x-1/2'
                  style={{ left: `${snippetEndPercent}%` }}
                />
              </>
            ) : null}

            <div
              className='pointer-events-none absolute inset-y-0 w-px bg-on-media/80'
              style={{ left: `${playheadPercent}%` }}
            />
          </>
        )}
      </div>

      {snippet ? (
        <div className='flex items-center justify-between gap-2'>
          <p className='text-2xs text-secondary-token'>
            Snippet: {formatSnippetRange(snippet.startMs, snippet.endMs)}
          </p>
          {onSaveSnippet ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => {
                handleSaveSnippet().catch(() => {});
              }}
              disabled={disabled || isSaving}
              data-testid='audio-snippet-save'
            >
              {isSaving ? 'Saving…' : 'Save snippet'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
