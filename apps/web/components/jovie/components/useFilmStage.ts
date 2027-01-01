'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

let owner: symbol | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function expand(next: symbol | null) {
  owner = next;
  for (const listener of listeners) listener();
}
const current = () => owner;
const idle = () => null;

export function useFilmStage(reduce: boolean) {
  const [id] = useState(() => Symbol());
  const active = useSyncExternalStore(subscribe, current, idle);
  const wide = active === id;
  const frame = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ rect: DOMRect; fraction: number } | null>(null);

  const toggle = useCallback(
    (y?: number) => {
      const rect = frame.current?.getBoundingClientRect();
      if (rect)
        anchor.current = {
          rect,
          fraction:
            y === undefined || !rect.height
              ? 0.5
              : (y - rect.top) / rect.height,
        };
      expand(wide ? null : id);
    },
    [id, wide]
  );

  useEffect(
    () => () => {
      if (owner === id) expand(null);
    },
    [id]
  );

  useEffect(() => {
    if (!wide) return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') toggle();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [wide, toggle]);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !wide) return;
    const panel = element.closest<HTMLElement>(
      '[data-testid="chat-message-scroll"]'
    );
    if (!panel) return;
    const fit = () => {
      element.style.width = panel.clientWidth + 'px';
      element.style.marginInline =
        'calc((100% - ' + panel.clientWidth + 'px) / 2)';
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(panel);
    return () => {
      resize.disconnect();
      element.style.width = '';
      element.style.marginInline = '';
    };
  }, [wide]);

  // Measure the final row immediately. Only the picture's transform animates,
  // leaving the virtualizer's translateY and ResizeObserver measurements intact.
  useLayoutEffect(() => {
    const element = frame.current;
    const before = anchor.current;
    anchor.current = null;
    if (!element || !before) return;
    const panel = element.closest<HTMLElement>(
      '[data-testid="chat-message-scroll"]'
    );
    const { rect, fraction } = before;
    const now = element.getBoundingClientRect();
    let target = rect.top - (now.height - rect.height) * fraction;
    const view = panel?.getBoundingClientRect();
    // A film that fits stays whole, however near the edge it was opened.
    if (view && now.height <= view.height)
      target = Math.min(Math.max(target, view.top), view.bottom - now.height);
    if (panel) panel.scrollTop += now.top - target;
    const after = element.getBoundingClientRect();
    if (!after.width) return;
    const style = getComputedStyle(element);
    const duration = Number.parseFloat(
      style.getPropertyValue('--duration-slow')
    );
    const animation =
      !reduce && duration
        ? element.animate(
            [
              {
                transform: `translate(${rect.left - after.left}px, ${rect.top - after.top}px) scale(${rect.width / after.width})`,
              },
              { transform: 'none' },
            ],
            { duration, easing: style.getPropertyValue('--ease-out').trim() }
          )
        : undefined;
    // A windowed row can acquire its new offset one layout pass later.
    const figure = element.parentElement;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        if (panel && figure)
          panel.scrollTop += figure.getBoundingClientRect().top - target;
      });
    });
    return () => {
      animation?.cancel();
      cancelAnimationFrame(raf);
    };
  }, [wide, reduce]);
  return { frame, wide, toggle, blocked: active !== null && !wide };
}
