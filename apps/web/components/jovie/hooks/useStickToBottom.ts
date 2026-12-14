'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { observeDesktopVisualActivity } from '@/lib/desktop/electron-bridge';

/** Scroll distance (px) from bottom before considering "scrolled away". */
export const SCROLL_THRESHOLD = 200;

/** Extra px so the primary auth CTA is not flush against the composer edge. */
const AUTH_PRIMARY_CTA_CLEARANCE_PX = 8;

/**
 * Pin a chat transcript so the latest content stays in view.
 *
 * When an onboarding AuthShell card is present (`data-onboarding-auth-anchor`),
 * scroll that card to the start of the scrollport so its heading clears
 * `.system-b-chat-thread-top-fade` (ONB-27). Tall AuthShell cards used to sit
 * under `scrollTop = scrollHeight`, which left Reserve/Claim h1 inside the
 * masked band while OAuth below stayed visible.
 *
 * ONB-94: after the start pin, if Send / Continue (primary email CTA) still
 * sits below the scrollport (clipped by the docked Reply composer), nudge
 * scroll so the CTA is fully tappable. Signup usability wins when heading and
 * CTA cannot both fit.
 */
export function pinTranscriptToLatest(container: HTMLElement): void {
  const authAnchor = container.querySelector('[data-onboarding-auth-anchor]');
  if (authAnchor instanceof HTMLElement) {
    authAnchor.scrollIntoView({ block: 'start', behavior: 'auto' });
    ensureAuthPrimaryCtaInScrollport(container, authAnchor);
    return;
  }
  container.scrollTop = container.scrollHeight;
}

function ensureAuthPrimaryCtaInScrollport(
  container: HTMLElement,
  authAnchor: HTMLElement
): void {
  const cta =
    authAnchor.querySelector<HTMLElement>(
      '[data-onboarding-auth-primary-cta]'
    ) ?? authAnchor.querySelector<HTMLElement>('button[type="submit"]');
  if (!cta) return;

  const containerRect = container.getBoundingClientRect();
  const ctaRect = cta.getBoundingClientRect();
  const overflow =
    ctaRect.bottom - (containerRect.bottom - AUTH_PRIMARY_CTA_CLEARANCE_PX);
  if (overflow <= 0) return;

  container.scrollTop += overflow;
}

const SERVER_STUCK = () => true;

interface StuckStore {
  getSnapshot: () => boolean;
  setStuck: (stuck: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

function createStuckStore(): StuckStore {
  let stuck = true;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => stuck,
    setStuck: next => {
      if (stuck === next) return;
      stuck = next;
      for (const listener of listeners) listener();
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface StickToBottomController<
  ScrollElement extends HTMLElement = HTMLDivElement,
> {
  /** Manually set stuck state (e.g., when clicking scroll-to-bottom button) */
  setStuckToBottom: (stuck: boolean) => void;
  /** Notifies subscribers without rendering the controller's caller. */
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => boolean;
  /**
   * Legacy scroll handler — stuck detection is driven by IntersectionObserver.
   * Kept as a no-op so existing call sites can keep `onScroll={onScroll}`.
   */
  onScroll: () => void;
  /** Ref to attach to the virtualizer's total-size inner container */
  totalSizeRef: React.RefCallback<HTMLDivElement>;
  /** Ref to attach to the scroll container */
  scrollContainerRef: React.RefObject<ScrollElement | null>;
  /** Ref to attach to a 1px sentinel at the bottom of the transcript */
  bottomSentinelRef: React.RefCallback<HTMLDivElement>;
}

interface UseStickToBottomReturn extends StickToBottomController {
  /** Whether the scroll is currently pinned to the bottom */
  isStuckToBottom: boolean;
}

/**
 * Implements sticky-to-bottom scroll behavior for virtualized chat.
 *
 * Uses IntersectionObserver on a bottom sentinel (no sync layout reads on scroll)
 * and a rAF-batched ResizeObserver to follow content growth during streaming.
 * Scroll-to-bottom only fires when the sentinel is already in view; appending
 * a new message while the user is scrolled away does NOT force them back down.
 */
export function useStickToBottomController<
  ScrollElement extends HTMLElement = HTMLDivElement,
>(messageCount?: number): StickToBottomController<ScrollElement> {
  const [store] = useState(createStuckStore);
  const scrollContainerRef = useRef<ScrollElement>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const intersectionObserverRef = useRef<IntersectionObserver | null>(null);
  const sentinelNodeRef = useRef<HTMLDivElement | null>(null);
  const isStuckRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);
  const visualActiveRef = useRef(true);
  const restoringPinnedRef = useRef(false);
  // Viewport bottom edge (scrollTop + clientHeight) when the transcript was
  // last pinned. Content growth moves scrollHeight but not this edge; only a
  // user scroll moves the viewport up from it.
  const pinnedViewportBottomRef = useRef<number | null>(null);

  const setStuckToBottom = useCallback(
    (stuck: boolean) => {
      if (!stuck) restoringPinnedRef.current = false;
      const container = scrollContainerRef.current;
      pinnedViewportBottomRef.current =
        stuck && container
          ? container.scrollTop + container.clientHeight
          : null;
      isStuckRef.current = stuck;
      store.setStuck(stuck);
    },
    [store]
  );

  const updateStuckFromIntersection = useCallback(
    (intersecting: boolean) => {
      if (!visualActiveRef.current || restoringPinnedRef.current) return;
      if (isStuckRef.current === intersecting) return;
      const container = scrollContainerRef.current;
      pinnedViewportBottomRef.current =
        intersecting && container
          ? container.scrollTop + container.clientHeight
          : null;
      isStuckRef.current = intersecting;
      store.setStuck(intersecting);
    },
    [store]
  );

  const scheduleScrollToBottom = useCallback(() => {
    if (!visualActiveRef.current || scrollRafRef.current !== null) return;

    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (!visualActiveRef.current || !isStuckRef.current) {
        restoringPinnedRef.current = false;
        return;
      }

      const container = scrollContainerRef.current;
      if (!container) {
        restoringPinnedRef.current = false;
        return;
      }

      const clientHeight = container.clientHeight;
      if (clientHeight > 0) {
        const viewportBottom = container.scrollTop + clientHeight;
        const distanceFromBottom = container.scrollHeight - viewportBottom;
        const pinnedViewportBottom = pinnedViewportBottomRef.current;
        // The sentinel observer delivers after the scroll. A resize in that
        // gap used to assign scrollTop and jump the transcript back down,
        // which is a dropped frame on the way through the list. Only a
        // viewport that moved up from where it was pinned counts as the user
        // leaving: one tall append (a tool card plus its reply, JOV-10131)
        // grows scrollHeight past the threshold without any scroll.
        const leftPinnedBottom =
          pinnedViewportBottom === null ||
          pinnedViewportBottom - viewportBottom > SCROLL_THRESHOLD;
        if (distanceFromBottom > SCROLL_THRESHOLD && leftPinnedBottom) {
          restoringPinnedRef.current = false;
          setStuckToBottom(false);
          return;
        }
      }

      pinTranscriptToLatest(container);
      pinnedViewportBottomRef.current =
        container.scrollTop + container.clientHeight;
      if (restoringPinnedRef.current) {
        // IO callbacks can deliver hidden samples after this restoration frame.
        // Drain those samples; subsequent user-scroll observations still apply.
        intersectionObserverRef.current?.takeRecords();
      }
      restoringPinnedRef.current = false;
    });
  }, [setStuckToBottom]);

  useEffect(
    () =>
      observeDesktopVisualActivity(active => {
        if (active === visualActiveRef.current) return;
        visualActiveRef.current = active;
        if (!active) {
          restoringPinnedRef.current = false;
          if (scrollRafRef.current !== null) {
            cancelAnimationFrame(scrollRafRef.current);
            scrollRafRef.current = null;
          }
        } else if (isStuckRef.current) {
          // Ignore the pre-restoration offscreen sentinel from hidden growth.
          restoringPinnedRef.current = true;
          scheduleScrollToBottom();
        }
      }),
    [scheduleScrollToBottom]
  );
  // Only re-pin on the initial load (0 → positive), never on per-message appends.
  // Pinning on every messageCount change forced the viewport back to bottom
  // whenever a new row was appended even when the user had scrolled up (JOV-11948).
  const prevMessageCountRef = useRef(0);
  useEffect(() => {
    if (messageCount === undefined) return;
    const prev = prevMessageCountRef.current;
    prevMessageCountRef.current = messageCount;
    if (prev === 0 && messageCount > 0) {
      setStuckToBottom(true);
    }
  }, [messageCount, setStuckToBottom]);

  const attachSentinelObserver = useCallback(
    (sentinel: HTMLDivElement | null) => {
      sentinelNodeRef.current = sentinel;

      if (intersectionObserverRef.current) {
        intersectionObserverRef.current.disconnect();
        intersectionObserverRef.current = null;
      }

      if (!sentinel) return;

      const root = scrollContainerRef.current;
      if (!root || typeof IntersectionObserver === 'undefined') return;

      const observer = new IntersectionObserver(
        entries => {
          // This observer watches one sentinel; a delayed callback may batch
          // several states, so the last sampled state is authoritative.
          const entry = entries.at(-1);
          if (!entry) return;
          updateStuckFromIntersection(entry.isIntersecting);
        },
        {
          root,
          threshold: 0,
          rootMargin: `0px 0px ${SCROLL_THRESHOLD}px 0px`,
        }
      );

      observer.observe(sentinel);
      intersectionObserverRef.current = observer;
    },
    [updateStuckFromIntersection]
  );

  const bottomSentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      attachSentinelObserver(node);
    },
    [attachSentinelObserver]
  );

  useEffect(() => {
    if (!sentinelNodeRef.current) return;
    attachSentinelObserver(sentinelNodeRef.current);
  }, [attachSentinelObserver]);

  const totalSizeRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect();
        resizeObserverRef.current = null;
      }

      if (!node || typeof ResizeObserver === 'undefined') return;

      const observer = new ResizeObserver(() => {
        scheduleScrollToBottom();
      });

      observer.observe(node);
      resizeObserverRef.current = observer;
    },
    [scheduleScrollToBottom]
  );

  const onScroll = useCallback(() => {
    // Stuck detection is handled by IntersectionObserver — avoid layout reads here.
  }, []);

  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
      intersectionObserverRef.current?.disconnect();
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  return {
    setStuckToBottom,
    subscribe: store.subscribe,
    getSnapshot: store.getSnapshot,
    onScroll,
    totalSizeRef,
    scrollContainerRef,
    bottomSentinelRef,
  };
}

export function useStickToBottom(
  messageCount?: number
): UseStickToBottomReturn {
  const controller = useStickToBottomController(messageCount);
  const isStuckToBottom = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    SERVER_STUCK
  );
  return { ...controller, isStuckToBottom };
}
