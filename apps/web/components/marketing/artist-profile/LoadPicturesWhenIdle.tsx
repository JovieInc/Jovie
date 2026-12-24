'use client';

import { useEffect } from 'react';

interface LoadPicturesWhenIdleProps {
  /** Id of the element whose lazy pictures load once the page is idle. */
  readonly withinId: string;
}

/**
 * Lazy pictures only start near the viewport, so a fast jump down the page, a
 * print, or a full-page capture meets empty frames. Once the page has loaded
 * and gone idle, this asks for the rest. First paint is unchanged, and visitors
 * who ask for less data keep plain lazy loading.
 */
export function LoadPicturesWhenIdle({
  withinId,
}: Readonly<LoadPicturesWhenIdleProps>) {
  useEffect(() => {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (connection?.saveData) return;

    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = () => {
      const pictures = document
        .getElementById(withinId)
        ?.querySelectorAll<HTMLImageElement>('img[loading="lazy"]');
      for (const picture of pictures ?? []) {
        if (picture.getClientRects().length > 0) {
          picture.setAttribute('loading', 'eager');
        }
      }
    };
    const schedule = () => {
      if (typeof globalThis.requestIdleCallback === 'function') {
        idleId = globalThis.requestIdleCallback(load, { timeout: 2000 });
      } else {
        timer = setTimeout(load, 200);
      }
    };

    if (document.readyState === 'complete') schedule();
    else window.addEventListener('load', schedule, { once: true });

    return () => {
      window.removeEventListener('load', schedule);
      if (idleId !== undefined) globalThis.cancelIdleCallback(idleId);
      clearTimeout(timer);
    };
  }, [withinId]);

  return null;
}
