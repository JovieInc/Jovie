'use client';

import { type RefObject, useEffect, useState } from 'react';
import { isFormElement } from '@/lib/utils/keyboard';

const HOLD_MS = 1500;

// @coverage-via apps/web/hooks/useHoldToRevealShortcuts.test.tsx
export function useHoldToRevealShortcuts(
  scopeRef: RefObject<HTMLElement | null>,
  enabled = true
) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let holding = false;

    function cancel() {
      clearTimeout(timer);
      holding = false;
      setRevealed(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      const isChord =
        event.key.toLowerCase() === 'p' &&
        event.metaKey !== event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey;

      if (event.isComposing || event.keyCode === 229 || !isChord) {
        cancel();
        return;
      }

      const scope = scopeRef.current;
      const target = event.target;
      const path = event.composedPath();
      if (
        !scope ||
        (!(target instanceof Node && scope.contains(target)) &&
          !path.includes(scope) &&
          // With no focused element, the live shell owns page-level keys.
          target !== document.body) ||
        path.some(isFormElement) ||
        isFormElement(document.activeElement)
      ) {
        cancel();
        return;
      }

      // Suppress Print on repeats as well, but start a timer only once.
      event.preventDefault();
      if (event.repeat || holding) return;

      holding = true;
      timer = setTimeout(() => setRevealed(true), HOLD_MS);
    }

    function onKeyUp(event: KeyboardEvent) {
      if (['meta', 'control', 'p'].includes(event.key.toLowerCase())) {
        cancel();
      }
    }

    function onVisibilityChange() {
      if (document.hidden) cancel();
    }

    function onFocusIn(event: FocusEvent) {
      if (event.composedPath().some(isFormElement)) cancel();
    }

    window.addEventListener('keydown', onKeyDown, { capture: true, signal });
    window.addEventListener('keyup', onKeyUp, { capture: true, signal });
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener('pointerdown', cancel, { capture: true, signal });
    window.addEventListener('compositionstart', cancel, {
      capture: true,
      signal,
    });
    window.addEventListener('focusin', onFocusIn, { capture: true, signal });
    document.addEventListener('visibilitychange', onVisibilityChange, {
      signal,
    });

    return () => {
      controller.abort();
      cancel();
    };
  }, [enabled, scopeRef]);

  return enabled && revealed;
}
