'use client';

import { useEffect } from 'react';

const LIGHT = 'skeleton-light';

function keepTime(animation: Animation) {
  if ((animation as CSSAnimation).animationName === LIGHT)
    animation.startTime = 0;
}

/**
 * Puts every loading block's light on the document's own clock, so blocks that
 * appear at different moments still share one sweep. Only the start of a
 * loading light is handled; nothing runs per frame.
 */
export function useSkeletonClock() {
  useEffect(() => {
    if (!document.getAnimations) return;
    const start = (event: AnimationEvent) => {
      if (event.animationName === LIGHT && event.target instanceof Element)
        event.target.getAnimations().forEach(keepTime);
    };
    document.addEventListener('animationstart', start);
    // Blocks that the server drew started before this ran.
    document.getAnimations().forEach(keepTime);
    return () => document.removeEventListener('animationstart', start);
  }, []);
}
