'use client';

import { useEffect, useState } from 'react';

const IDLE_FALLBACK_MS = 200;

/**
 * False until the page has loaded and the browser is idle. Pictures below the
 * first screen stay lazy until then, so they never compete with it, and are
 * requested afterwards even when nobody scrolls (a print or full-page capture).
 */
export function useIdleReady(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelIdle = () => {};
    const whenLoaded = () => {
      const markReady = () => setReady(true);
      if (typeof globalThis.requestIdleCallback === 'function') {
        const handle = globalThis.requestIdleCallback(markReady);
        cancelIdle = () => globalThis.cancelIdleCallback(handle);
        return;
      }
      const handle = globalThis.setTimeout(markReady, IDLE_FALLBACK_MS);
      cancelIdle = () => globalThis.clearTimeout(handle);
    };

    if (document.readyState === 'complete') whenLoaded();
    else globalThis.addEventListener('load', whenLoaded, { once: true });

    return () => {
      globalThis.removeEventListener('load', whenLoaded);
      cancelIdle();
    };
  }, []);

  return ready;
}
