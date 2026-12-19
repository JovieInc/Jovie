'use client';

import { PlainButton } from '@jovie/ui';
import { Download } from 'lucide-react';
import Image from 'next/image';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/media-canvas-types';
import { cn } from '@/lib/utils';

export function ArtworkStage({
  item,
  zoomToggleRef,
  enableZoomShortcut,
}: {
  readonly item: MediaCanvasItem;
  readonly zoomToggleRef: { current: (() => void) | null };
  readonly enableZoomShortcut: boolean;
}) {
  const [zoom, setZoom] = useState<'fit' | 'actual'>('fit');
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const stageRef = useRef<HTMLElement>(null);
  const imageFrameRef = useRef<HTMLDivElement>(null);
  const actualSize = zoom === 'actual' ? size : undefined;
  const toggleZoom = useCallback(() => {
    if (!size || failed) return;
    setZoom(value => (value === 'fit' ? 'actual' : 'fit'));
  }, [failed, size]);

  useEffect(() => {
    zoomToggleRef.current = toggleZoom;
    return () => {
      if (zoomToggleRef.current === toggleZoom) zoomToggleRef.current = null;
    };
  }, [toggleZoom, zoomToggleRef]);

  useLayoutEffect(() => {
    if (!actualSize) return;
    const stage = stageRef.current;
    if (!stage) return;
    stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2);
    stage.scrollTop = Math.max(
      0,
      (stage.scrollHeight - stage.clientHeight) / 2
    );
  }, [actualSize]);

  return (
    <>
      <section
        ref={stageRef}
        aria-label={actualSize ? 'Artwork at 100%' : 'Artwork Preview'}
        tabIndex={enableZoomShortcut || actualSize ? 0 : undefined}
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
              ref={imageFrameRef}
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

export function MediaUnavailable({ item }: { readonly item: MediaCanvasItem }) {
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
