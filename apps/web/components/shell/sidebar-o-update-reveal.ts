'use client';

import { useEffect, useRef, useState } from 'react';
import type { SidebarOUpdate } from './SidebarOPresence';

/** A check that ends sooner than this never shows. */
export const SIDEBAR_O_UPDATING_DELAY_MS = 400;
/** Once revealed, the status stays at least this long so it never flickers. */
export const SIDEBAR_O_UPDATING_MIN_MS = 600;
/** A real update waits this long before it shows, so a burst reads as one. */
export const SIDEBAR_O_UPDATE_REVEAL_MS = SIDEBAR_O_UPDATING_DELAY_MS;
/** An update stays at least this long before a newer one replaces it. */
export const SIDEBAR_O_UPDATE_MIN_MS = SIDEBAR_O_UPDATING_MIN_MS;
/** An update holds this long after it shows, then fades. */
export const SIDEBAR_O_SYNCED_HOLD_MS = 2400;

/**
 * Reveal a real update: wait the reveal delay, show, hold, then fade. A newer
 * update replaces the text once the current one has shown its minimum, and
 * restarts the hold. The text it paints survives the fade.
 */
export function useUpdateReveal(
  update: SidebarOUpdate | null,
  onDone: (() => void) | undefined
) {
  const [painted, setPainted] = useState<SidebarOUpdate | null>(null);
  const [visible, setVisible] = useState(false);
  const shownAt = useRef(0);
  const done = useRef(onDone);
  const latest = useRef(update);
  const visibleRef = useRef(false);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    done.current = onDone;
    latest.current = update;
    visibleRef.current = visible;
  });
  const id = update?.id;

  useEffect(() => {
    const next = latest.current;
    if (id === undefined || !next) return;
    const delay = visibleRef.current
      ? Math.max(0, SIDEBAR_O_UPDATE_MIN_MS - (Date.now() - shownAt.current))
      : SIDEBAR_O_UPDATE_REVEAL_MS;
    const show = setTimeout(() => {
      shownAt.current = Date.now();
      setPainted(next);
      setVisible(true);
      // Each paint restarts the hold; the hold outlives a cleared update so
      // a shown line always fades instead of sticking.
      if (hold.current) clearTimeout(hold.current);
      hold.current = setTimeout(() => {
        hold.current = undefined;
        setVisible(false);
        done.current?.();
      }, SIDEBAR_O_SYNCED_HOLD_MS);
    }, delay);
    return () => clearTimeout(show);
  }, [id]);

  useEffect(
    () => () => {
      if (hold.current) clearTimeout(hold.current);
    },
    []
  );

  return { painted, visible };
}
