'use client';

import { type RefObject, useLayoutEffect, useRef } from 'react';

/**
 * Resets a shared scroll container's vertical offset to 0 whenever the active
 * primary profile tab changes, without disturbing initial mount or history
 * scroll restoration.
 */
export function useResetScrollOnTabChange(
  scrollRef: RefObject<HTMLElement | null>,
  activeTab: string
): void {
  const previousTabRef = useRef(activeTab);

  useLayoutEffect(() => {
    if (previousTabRef.current === activeTab) {
      return;
    }
    previousTabRef.current = activeTab;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [activeTab, scrollRef]);
}
