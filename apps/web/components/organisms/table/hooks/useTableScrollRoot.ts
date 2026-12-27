'use client';

// @coverage-via apps/web/components/organisms/table/organisms/UnifiedTable.test.tsx
import { useCallback, useEffect, useRef, useState } from 'react';

export function useTableScrollRoot(caption?: string) {
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const setTableContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (tableContainerRef.current === node) return;
      tableContainerRef.current = node;
      setScrollRoot(node);
    },
    [setScrollRoot]
  );

  // Offer native arrow-key scrolling only while the table overflows.
  useEffect(() => {
    if (!scrollRoot) return;
    const measure = () => {
      if (
        scrollRoot.scrollWidth > scrollRoot.clientWidth ||
        scrollRoot.scrollHeight > scrollRoot.clientHeight
      ) {
        scrollRoot.setAttribute('tabindex', '0');
        scrollRoot.setAttribute('role', 'region');
        scrollRoot.setAttribute('aria-label', caption ?? 'Data table');
      } else {
        scrollRoot.removeAttribute('tabindex');
        scrollRoot.removeAttribute('role');
        scrollRoot.removeAttribute('aria-label');
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(scrollRoot);
    const table = scrollRoot.querySelector('table');
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [scrollRoot, caption]);

  return { tableContainerRef, scrollRoot, setTableContainerRef };
}
