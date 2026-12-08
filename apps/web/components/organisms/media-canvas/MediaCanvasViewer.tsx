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
  useMediaCanvasTransport,
} from '@/components/organisms/audio-chrome-state';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/utils/formatDuration';
import styles from './MediaCanvasViewer.module.css';
import type {
  MediaCanvasItem,
  MediaCanvasViewerProps,
} from './media-canvas-types';
import {
  revealSelectedThumb,
  useMediaCanvasTransportController,
} from './useMediaCanvasTransportController';

export type {
  MediaCanvasItem,
  MediaCanvasViewerProps,
} from './media-canvas-types';

export function MediaCanvasViewer({
  items,
  index,
  onIndexChange,
  onClose,
}: MediaCanvasViewerProps) {
  // A file the browser can't decode (an iPhone .mov in Chrome) would sit as a
  // silent black frame; remember the src so the canvas says so instead.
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

  const { attachVideo, toggleVideo } = useMediaCanvasTransportController({
    open,
    current,
    at,
    count: items.length,
    step,
  });

  // Warm the neighbouring photos so stepping is instant.
  useEffect(() => {
    if (!open) return;
    for (const item of [items[at - 1], items[at + 1]]) {
      if (item?.kind === 'image') preload(item.src, { as: 'image' });
    }
  }, [open, items, at]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.hasAttribute('data-artwork-scroll')
      )
        return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === ' ' && current?.kind === 'video') {
        // Claim Space so the shell's audio shortcut (which respects
        // defaultPrevented) can't resume the track: one playback owner.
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
    <CanvasShell
      open={open}
      title={title}
      onClose={onClose}
      onKeyDown={onKeyDown}
    >
      {current ? (
        <div
          className={cn(
            'dark flex size-full min-h-0 min-w-0 flex-col bg-surface-2 text-on-media',
            styles.safeArea
          )}
        >
          <header className='flex min-h-12 shrink-0 items-center gap-2 border-b border-on-media/10 px-2 sm:gap-3 sm:px-4'>
            <p className='min-w-0 flex-1 truncate text-sm font-medium'>
              {current.label ?? current.alt}
            </p>
            <span
              aria-live='polite'
              className='shrink-0 whitespace-nowrap text-xs tabular-nums text-on-media/80'
            >
              {at + 1} / {items.length}
            </span>
            {items.length > 1 ? (
              <nav
                className='flex shrink-0 items-center'
                aria-label='Browse Media'
              >
                {[
                  {
                    label: 'Previous',
                    Icon: ChevronLeft,
                    delta: -1,
                    disabled: at === 0,
                  },
                  {
                    label: 'Next',
                    Icon: ChevronRight,
                    delta: 1,
                    disabled: at === items.length - 1,
                  },
                ].map(({ label, Icon, delta, disabled }) => (
                  <PlainButton
                    key={label}
                    aria-label={label}
                    disabled={disabled}
                    onClick={() => step(delta)}
                    className={canvasIconButton}
                  >
                    <Icon className='size-5' aria-hidden='true' />
                  </PlainButton>
                ))}
              </nav>
            ) : null}
            <PlainButton
              onClick={onClose}
              aria-label='Close Viewer'
              className={canvasIconButton}
            >
              <X className='size-4' aria-hidden='true' />
            </PlainButton>
          </header>

          <div
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col',
              current.kind === 'image' && 'lg:flex-row'
            )}
          >
            {current.kind === 'video' && failedSrc === current.src ? (
              <div className='m-auto'>
                <MediaUnavailable item={current} />
              </div>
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
                className='m-auto min-h-0 max-h-full max-w-full rounded-md object-contain p-2 sm:p-4'
              />
            ) : (
              <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
                <ArtworkStage key={`${at}:${current.src}`} item={current} />
              </div>
            )}
            {current.kind === 'video' && failedSrc !== current.src ? (
              <CanvasTransportBar />
            ) : null}

            {items.length > 1 ? (
              <section
                aria-label='Media Thumbnails'
                className={cn(
                  'flex min-w-0 shrink-0 gap-2 overflow-x-auto scroll-p-3 overscroll-contain border-t border-on-media/10 p-3',
                  current.kind === 'image' &&
                    'lg:w-28 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:border-t-0 lg:border-l'
                )}
              >
                {items.map((item, i) => (
                  <PlainButton
                    key={item.src}
                    ref={i === at ? revealSelectedThumb : undefined}
                    onClick={() => onIndexChange(i)}
                    aria-label={`Show ${item.alt}`}
                    aria-current={i === at || undefined}
                    className={cn(
                      'relative h-14 w-20 shrink-0 overflow-hidden rounded-md border bg-on-media/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-media',
                      current.kind === 'image' && 'lg:h-16 lg:w-full',
                      i === at
                        ? 'border-on-media ring-1 ring-on-media'
                        : 'border-on-media/20 hover:border-on-media/70'
                    )}
                  >
                    <MediaThumb item={item} fit='contain' />
                  </PlainButton>
                ))}
              </section>
            ) : null}
          </div>
        </div>
      ) : null}
    </CanvasShell>
  );
}

function CanvasShell({
  open,
  title,
  onClose,
  onKeyDown,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  readonly children: React.ReactNode;
}) {
  const openerRef = useRef<HTMLElement | null>(null);

  return (
    <Dialog open={open} onOpenChange={next => !next && onClose()}>
      <DialogContent
        variant='fullscreen'
        hideClose
        className='[html[data-electron-platform=darwin]_&]:[-webkit-app-region:no-drag]'
        testId='media-canvas-viewer'
        aria-describedby={undefined}
        onKeyDown={onKeyDown}
        onOpenAutoFocus={() => {
          const opener = document.activeElement;
          openerRef.current =
            opener instanceof HTMLElement && opener !== document.body
              ? opener
              : null;
        }}
        onCloseAutoFocus={event => {
          // Controlled viewers open from surface-owned buttons, without a
          // Radix trigger for the modal to restore focus to.
          const opener = openerRef.current;
          openerRef.current = null;
          if (!opener?.isConnected) return;
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }}
      >
        <DialogPrimitive.Title className='sr-only'>
          {title}
        </DialogPrimitive.Title>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const canvasIconButton =
  'grid size-11 shrink-0 place-items-center rounded-md text-on-media hover:bg-on-media/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-on-media disabled:opacity-35 disabled:hover:bg-transparent';

/** In-canvas video transport: the same `audio-chrome-state` the dock renders. */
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

function ArtworkStage({ item }: { readonly item: MediaCanvasItem }) {
  const [zoom, setZoom] = useState<'fit' | 'actual'>('fit');
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const actualSize = zoom === 'actual' ? size : undefined;

  return (
    <>
      <section
        aria-label={actualSize ? 'Artwork at 100%' : 'Artwork Preview'}
        tabIndex={actualSize ? 0 : undefined}
        data-artwork-scroll={actualSize ? '' : undefined}
        className={cn(
          'relative flex min-h-0 flex-1 p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-on-media sm:p-4',
          actualSize ? 'overflow-auto overscroll-contain' : 'overflow-hidden'
        )}
      >
        {failed ? (
          <div className='m-auto'>
            <MediaUnavailable item={item} />
          </div>
        ) : (
          <>
            {!size ? (
              <p
                role='status'
                className='pointer-events-none absolute inset-0 grid place-items-center text-sm text-on-media/80'
              >
                Loading artwork…
              </p>
            ) : null}
            <div
              className={cn(
                'relative m-auto shrink-0',
                !actualSize && 'size-full'
              )}
              style={actualSize}
            >
              <Image
                src={item.src}
                alt={item.alt}
                fill
                unoptimized
                loading='eager'
                sizes='100vw'
                onLoad={({ currentTarget }) => {
                  setSize({
                    width: currentTarget.naturalWidth,
                    height: currentTarget.naturalHeight,
                  });
                }}
                onError={() => setFailed(true)}
                className='object-contain'
              />
            </div>
          </>
        )}
      </section>
      <fieldset
        aria-label='Artwork Zoom'
        className='flex shrink-0 justify-center gap-1 pb-2'
      >
        {(['fit', 'actual'] as const).map(mode => (
          <PlainButton
            key={mode}
            aria-pressed={zoom === mode}
            disabled={!size || failed}
            onClick={() => setZoom(mode)}
            className='min-h-9 min-w-12 rounded-md px-2 text-xs font-medium text-on-media/80 hover:bg-on-media/10 focus-visible:outline-2 focus-visible:outline-on-media disabled:opacity-50 aria-pressed:bg-on-media/15 aria-pressed:text-on-media'
          >
            {mode === 'fit' ? 'Fit' : '100%'}
          </PlainButton>
        ))}
      </fieldset>
    </>
  );
}

/** Stands in for a file the browser couldn't decode, with the original. */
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
