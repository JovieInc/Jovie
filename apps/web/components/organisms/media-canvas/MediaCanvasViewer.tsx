'use client';

import { Dialog, DialogContent, PlainButton } from '@jovie/ui';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { preload } from 'react-dom';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import { SeekBar } from '@/components/atoms/SeekBar';
import {
  mediaCanvasTransport,
  publishMediaCanvasTransport,
  registerMediaCanvasTransport,
  useMediaCanvasTransport,
} from '@/components/organisms/audio-chrome-state';
import {
  pausePlaybackForInterruption,
  resumePlaybackAfterInterruption,
} from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/utils/formatDuration';

export interface MediaCanvasItem {
  readonly kind: 'image' | 'video';
  readonly src: string;
  readonly poster?: string;
  readonly alt: string;
  readonly label?: string;
}

export interface MediaCanvasViewerProps {
  readonly items: readonly MediaCanvasItem[];
  /** Index of the open item, or null when the viewer is closed. */
  readonly index: number | null;
  readonly onIndexChange: (index: number) => void;
  readonly onClose: () => void;
}

interface VideoPlaybackState {
  readonly isPlaying: boolean;
  readonly currentTime: number;
  readonly duration: number;
}

const IDLE_VIDEO_STATE: VideoPlaybackState = {
  isPlaying: false,
  currentTime: 0,
  duration: 0,
};

/**
 * Full-canvas photo and video viewer. The design system's full-screen Dialog
 * gives focus containment, Escape and the top layer; ←/→ step through items and the
 * filmstrip jumps. While open, the viewer registers as the media transport
 * owner on `audio-chrome-state` (JOV-7240): the shell audio dock renders
 * play/pause, scrub, time and next/previous for the canvas, and starting a
 * video pauses the audio track so there is only ever one playback owner.
 */
export function MediaCanvasViewer({
  items,
  index,
  onIndexChange,
  onClose,
}: MediaCanvasViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // The dialog portals its content in after the first commit, so the video
  // element is tracked as state: the wiring effect reruns once it exists.
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(
    null
  );
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    setVideoElement(element);
  }, []);
  const audioHoldRef = useRef(false);
  const [videoState, setVideoState] =
    useState<VideoPlaybackState>(IDLE_VIDEO_STATE);
  // A file the browser can't decode (an iPhone .mov in Chrome, an .avi) would
  // otherwise sit as a silent black frame. Remember which src failed so the
  // canvas says so and offers the original instead.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const open = index !== null && items.length > 0;
  const current = open ? items[Math.min(index, items.length - 1)] : undefined;
  const at = open ? Math.min(index, items.length - 1) : 0;

  const step = useCallback(
    (delta: number) => {
      const next = at + delta;
      if (next >= 0 && next < items.length) onIndexChange(next);
    },
    [at, items.length, onIndexChange]
  );

  // The dock's transport commands act on the current item regardless of when
  // they fire, so the controller reads through a ref that always points at
  // the latest step/element.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const toggleVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  // Register the canvas as the dock's transport owner for as long as it is
  // open — photos included, so dock next/previous steps through every item.
  useEffect(() => {
    if (!open) return;
    return registerMediaCanvasTransport({
      toggle: () => toggleVideo(),
      seek: time => {
        const video = videoRef.current;
        if (!video || !Number.isFinite(time)) return;
        if (!Number.isFinite(video.duration) || video.duration === 0) return;
        video.currentTime = Math.max(0, Math.min(time, video.duration));
      },
      next: () => stepRef.current(1),
      previous: () => stepRef.current(-1),
    });
  }, [open, toggleVideo]);

  // Wire the current video element to the transport: element events publish
  // playback state, and `play` takes an audio-interruption hold so the shell
  // track pauses while a canvas video owns playback (no auto-resume).
  useEffect(() => {
    const video = videoElement;
    if (!open || !current || current.kind !== 'video' || !video) {
      setVideoState(IDLE_VIDEO_STATE);
      return;
    }

    const releaseHold = () => {
      if (!audioHoldRef.current) return;
      audioHoldRef.current = false;
      resumePlaybackAfterInterruption();
    };
    const sync = () =>
      setVideoState({
        isPlaying: !video.paused && !video.ended,
        currentTime: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
      });
    const onPlay = () => {
      if (!audioHoldRef.current) {
        audioHoldRef.current = true;
        pausePlaybackForInterruption();
      }
      sync();
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', releaseHold);
    video.addEventListener('ended', releaseHold);
    video.addEventListener('pause', sync);
    video.addEventListener('ended', sync);
    video.addEventListener('timeupdate', sync);
    video.addEventListener('durationchange', sync);
    video.addEventListener('loadedmetadata', sync);
    sync();
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', releaseHold);
      video.removeEventListener('ended', releaseHold);
      video.removeEventListener('pause', sync);
      video.removeEventListener('ended', sync);
      video.removeEventListener('timeupdate', sync);
      video.removeEventListener('durationchange', sync);
      video.removeEventListener('loadedmetadata', sync);
      releaseHold();
      setVideoState(IDLE_VIDEO_STATE);
    };
  }, [open, current, videoElement]);

  // Warm the neighbouring photos so stepping is instant.
  useEffect(() => {
    if (!open) return;
    for (const item of [items[at - 1], items[at + 1]]) {
      if (item?.kind === 'image') preload(item.src, { as: 'image' });
    }
  }, [open, items, at]);

  // Publish the transport snapshot the dock renders.
  useEffect(() => {
    if (!open || !current) return;
    publishMediaCanvasTransport({
      title: current.label ?? current.alt,
      index: at,
      count: items.length,
      isVideo: current.kind === 'video',
      isPlaying: videoState.isPlaying,
      currentTime: videoState.currentTime,
      duration: videoState.duration,
      hasNext: at < items.length - 1,
      hasPrevious: at > 0,
    });
  }, [open, current, at, items.length, videoState]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === ' ' && current?.kind === 'video') {
        // Claim Space for the canvas video so the shell's global audio
        // shortcut (which respects defaultPrevented) does not resume the
        // paused track — one playback owner at a time.
        event.preventDefault();
        toggleVideo();
      }
    },
    [current?.kind, step, toggleVideo]
  );

  const title = current
    ? `${current.alt} (${at + 1} of ${items.length})`
    : 'Media viewer';

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        variant='fullscreen'
        hideClose
        testId='media-canvas-viewer'
        aria-describedby={undefined}
        onKeyDown={onKeyDown}
      >
        <DialogPrimitive.Title className='sr-only'>
          {title}
        </DialogPrimitive.Title>
        {current ? (
          <div className='flex size-full min-h-0 flex-col bg-ink-on-media text-on-media'>
            <div className='flex h-12 shrink-0 items-center gap-3 px-4'>
              <p className='min-w-0 flex-1 truncate text-xs text-on-media/70'>
                {current.label ?? current.alt}
              </p>
              <span className='text-xs tabular-nums text-on-media/50'>
                {at + 1} / {items.length}
              </span>
              <PlainButton
                onClick={onClose}
                aria-label='Close Viewer'
                className='group grid size-11 place-items-center rounded-full text-on-media/70 hover:text-on-media focus-visible:outline-none'
              >
                <span className='grid size-8 place-items-center rounded-full group-hover:bg-on-media/10 group-focus-visible:ring-2 group-focus-visible:ring-on-media/40'>
                  <X className='size-4' aria-hidden='true' />
                </span>
              </PlainButton>
            </div>

            <div className='relative flex min-h-0 flex-1 items-center justify-center px-14'>
              {failedSrc === current.src ? (
                <MediaUnavailable item={current} />
              ) : current.kind === 'video' ? (
                // biome-ignore lint/a11y/useMediaCaption: evidence recordings have no caption track.
                <video
                  key={current.src}
                  ref={attachVideo}
                  src={current.src}
                  poster={current.poster}
                  autoPlay
                  playsInline
                  onError={() => setFailedSrc(current.src)}
                  className='max-h-full max-w-full rounded-md'
                />
              ) : (
                // The stage reserves the whole canvas, so the photo never
                // shifts layout as it loads; unoptimized keeps full resolution.
                <div className='relative size-full'>
                  <Image
                    key={current.src}
                    src={current.src}
                    alt={current.alt}
                    fill
                    unoptimized
                    loading='eager'
                    sizes='100vw'
                    onError={() => setFailedSrc(current.src)}
                    className='object-contain'
                  />
                </div>
              )}
              <NavButton
                side='left'
                disabled={at === 0}
                onClick={() => step(-1)}
              />
              <NavButton
                side='right'
                disabled={at === items.length - 1}
                onClick={() => step(1)}
              />
            </div>

            {current.kind === 'video' && failedSrc !== current.src ? (
              <CanvasTransportBar />
            ) : null}

            {items.length > 1 ? (
              <div className='flex h-20 shrink-0 items-center justify-center gap-2 overflow-x-auto px-4'>
                {items.map((item, i) => (
                  <PlainButton
                    key={item.src}
                    onClick={() => onIndexChange(i)}
                    aria-label={`Show ${item.alt}`}
                    aria-current={i === at || undefined}
                    className={cn(
                      'relative h-12 w-20 shrink-0 overflow-hidden rounded-md border transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/40',
                      i === at
                        ? 'border-on-media/80 opacity-100'
                        : 'border-on-media/10 opacity-50 hover:opacity-80'
                    )}
                  >
                    <MediaThumb item={item} />
                  </PlainButton>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Shown in place of a file the browser couldn't decode, so a failure is
 * never a silent black frame: say what happened and hand over the original.
 */
function MediaUnavailable({ item }: { readonly item: MediaCanvasItem }) {
  const message =
    item.kind === 'video'
      ? 'This video can’t play in this browser.'
      : 'This image can’t be shown here.';
  return (
    <div
      role='alert'
      data-testid='media-canvas-unavailable'
      className='flex max-w-sm flex-col items-center gap-3 text-center'
    >
      <p className='text-sm text-on-media/80'>{message}</p>
      <a
        href={item.src}
        download
        target='_blank'
        rel='noreferrer'
        className='inline-flex h-9 items-center gap-2 rounded-full bg-on-media/10 px-4 text-xs text-on-media hover:bg-on-media/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/40'
      >
        <Download className='size-3.5' aria-hidden='true' />
        Download original
      </a>
    </div>
  );
}

/**
 * In-canvas transport for the video item — the same state the shell audio
 * dock renders, driven through `audio-chrome-state` so dock buttons and this
 * row never disagree.
 */
function CanvasTransportBar() {
  const transport = useMediaCanvasTransport();
  if (!transport) return null;

  const elapsed = formatDuration(Math.round(transport.currentTime) * 1000);
  const total =
    transport.duration > 0
      ? formatDuration(Math.round(transport.duration) * 1000)
      : null;

  return (
    <section
      data-testid='media-canvas-transport'
      aria-label='Media Transport'
      className='flex h-14 shrink-0 items-center gap-3 px-4 sm:px-6'
    >
      <PlainButton
        onClick={() => mediaCanvasTransport.previous()}
        disabled={!transport.hasPrevious}
        aria-label='Previous Item'
        className='grid size-11 shrink-0 place-items-center rounded-full text-on-media/70 hover:text-on-media focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/40 disabled:opacity-30'
      >
        <SkipBack className='size-4' aria-hidden='true' fill='currentColor' />
      </PlainButton>
      <PlainButton
        onClick={() => mediaCanvasTransport.toggle()}
        aria-label={transport.isPlaying ? 'Pause video' : 'Play video'}
        className='grid size-11 shrink-0 place-items-center rounded-full bg-on-media/10 text-on-media hover:bg-on-media/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/40'
      >
        {transport.isPlaying ? (
          <Pause className='size-4' aria-hidden='true' fill='currentColor' />
        ) : (
          <PlayIcon size={16} aria-hidden='true' fill='currentColor' />
        )}
      </PlainButton>
      <PlainButton
        onClick={() => mediaCanvasTransport.next()}
        disabled={!transport.hasNext}
        aria-label='Next Item'
        className='grid size-11 shrink-0 place-items-center rounded-full text-on-media/70 hover:text-on-media focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/40 disabled:opacity-30'
      >
        <SkipForward
          className='size-4'
          aria-hidden='true'
          fill='currentColor'
        />
      </PlainButton>
      <span className='w-9 shrink-0 text-right text-3xs tabular-nums text-on-media/50'>
        {elapsed}
      </span>
      <span className='system-b-media-canvas-seek flex min-w-10 flex-1 items-center'>
        <SeekBar
          currentTime={transport.currentTime}
          duration={transport.duration}
          onSeek={time => mediaCanvasTransport.seek(time)}
        />
      </span>
      <span className='w-9 shrink-0 text-3xs tabular-nums text-on-media/50'>
        {total}
      </span>
    </section>
  );
}

function NavButton({
  side,
  disabled,
  onClick,
}: {
  readonly side: 'left' | 'right';
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <PlainButton
      onClick={onClick}
      disabled={disabled}
      aria-label={side === 'left' ? 'Previous' : 'Next'}
      className={cn(
        'group absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-on-media/80 hover:text-on-media focus-visible:outline-none disabled:opacity-0',
        side === 'left' ? 'left-3' : 'right-3'
      )}
    >
      <span className='grid size-10 place-items-center rounded-full bg-on-media/8 group-hover:bg-on-media/15 group-focus-visible:ring-2 group-focus-visible:ring-on-media/40'>
        <Icon className='size-5' aria-hidden='true' />
      </span>
    </PlainButton>
  );
}

/** Thumbnail with a play badge for video; shared by the viewer and callers. */
export function MediaThumb({
  item,
  fit = 'cover',
}: {
  readonly item: MediaCanvasItem;
  /** `contain` shows the whole frame (hero previews); `cover` fills (strips). */
  readonly fit?: 'cover' | 'contain';
}) {
  const still = item.kind === 'video' ? item.poster : item.src;
  return (
    <>
      {still ? (
        // Fills the caller's sized box, so the strip never shifts as it loads.
        <Image
          src={still}
          alt=''
          fill
          unoptimized
          sizes='100vw'
          loading='lazy'
          className={fit === 'contain' ? 'object-contain' : 'object-cover'}
        />
      ) : (
        <span className='block size-full bg-on-media/5' />
      )}
      {item.kind === 'video' ? (
        <span className='absolute inset-0 grid place-items-center'>
          <span className='grid size-6 place-items-center rounded-full bg-ink-on-media/60'>
            <Play
              className='size-3 fill-on-media text-on-media'
              aria-hidden='true'
            />
          </span>
        </span>
      ) : null}
    </>
  );
}
