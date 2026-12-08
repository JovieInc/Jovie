'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { focusPrimaryTarget } from './focus-primary-target';
import { resolveAppShellPrimaryFocusTarget } from './primary-focus-registry';

const MAX_FOCUS_ATTEMPTS = 48;

interface UseAppShellPrimaryFocusOptions {
  readonly enabled?: boolean;
}

/**
 * After client-side shell navigation, move focus to the route's declared
 * primary-focus target when policy allows (JOV-16975).
 */
export function useAppShellPrimaryFocus({
  enabled = true,
}: UseAppShellPrimaryFocusOptions = {}): void {
  const pathname = usePathname();
  const previousPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    const previousPath = previousPathRef.current;
    previousPathRef.current = pathname ?? null;
    // Only after in-shell client navigation — not the first paint.
    if (!pathname || previousPath === null || previousPath === pathname) return;

    const targetId = resolveAppShellPrimaryFocusTarget(pathname);
    if (!targetId) return;

    let attempts = 0;
    let frameId = 0;

    const tryFocus = () => {
      if (
        focusPrimaryTarget(document, targetId, {
          skipTextOnCoarsePointer: true,
        })
      ) {
        return;
      }
      if (++attempts >= MAX_FOCUS_ATTEMPTS) return;
      frameId = requestAnimationFrame(tryFocus);
    };

    // Defer until the destination route paints. focusPrimaryTarget always uses
    // preventScroll so reduced-motion users are not scrolled unpredictably.
    frameId = requestAnimationFrame(tryFocus);

    return () => {
      if (frameId) cancelAnimationFrame(frameId);
    };
  }, [enabled, pathname]);
}
