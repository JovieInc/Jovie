'use client';

import { JovieO } from '@jovie/ui/brand';
import { useEffect, useState } from 'react';
import { BRAND_MARK_MUTED_CLASS } from '@/lib/brand/tokens';
import { cn } from '@/lib/utils';
import './SkeletonLoaderO.css';

/** Rendered height of the loader O. */
export const SKELETON_O_SIZE_PX = 16;
/** A load that ends sooner than this never shows the O. */
export const SKELETON_O_DELAY_MS = 400;
/** Three turns of the `loading` loop (3 x 1250 ms), counted from when it shows. */
export const SKELETON_O_TURNS_MS = 3750;

// At most one loader O on screen: the first mounted skeleton owns the slot and
// any other renders nothing. The slot is handed back when its owner unmounts.
let slotOwner: symbol | null = null;

/**
 * The skeleton's one living O. Skeletons stay skeletons; this adds a small,
 * muted O in the header box that waits 400 ms (so a quick load never sees it),
 * fades in by opacity, turns three times, then holds still and says "Still
 * loading". Its box is reserved from the first frame, so showing it never
 * shifts anything. Decorative: the skeleton's own status text names the load.
 */
export function SkeletonLoaderO({
  className,
}: {
  readonly className?: string;
}) {
  const [owned, setOwned] = useState(false);
  const [visible, setVisible] = useState(false);
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (slotOwner) return;
    const me = Symbol('skeleton-o');
    slotOwner = me;
    setOwned(true);
    return () => {
      if (slotOwner === me) slotOwner = null;
    };
  }, []);

  // One effect owns both timers, so the O never waits on its own state: it
  // shows after the delay and stops three turns after that.
  useEffect(() => {
    if (!owned) return;
    const show = setTimeout(() => setVisible(true), SKELETON_O_DELAY_MS);
    const stop = setTimeout(
      () => setStill(true),
      SKELETON_O_DELAY_MS + SKELETON_O_TURNS_MS
    );
    return () => {
      clearTimeout(show);
      clearTimeout(stop);
    };
  }, [owned]);

  if (!owned) return null;
  return (
    <span
      data-skeleton-o=''
      data-state={visible ? 'visible' : 'hidden'}
      data-still={still ? 'true' : 'false'}
      className={cn('skeleton-loader-o flex items-center gap-1.5', className)}
    >
      <span
        aria-hidden={still ? undefined : true}
        className='skeleton-loader-o-note text-2xs text-tertiary-token'
      >
        Still loading
      </span>
      <span
        aria-hidden='true'
        className={cn('flex shrink-0', BRAND_MARK_MUTED_CLASS)}
      >
        <JovieO size={SKELETON_O_SIZE_PX} state={still ? 'idle' : 'loading'} />
      </span>
    </span>
  );
}
