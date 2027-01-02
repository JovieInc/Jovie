'use client';

import {
  type CSSProperties,
  type PointerEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import type { ProfilePrimaryTab } from './contracts';
import type { ProfileContentTab } from './nav/visible-profile-tabs';
import {
  contentTop,
  findScroller,
  paneIndexOf,
  scrollsSideways,
} from './profile-tab-panes-geometry';

// Home follows the featured cover when present. Without one it marks the top.
export const HOME_LIT_MAX_SCROLL_PX = 8;
export const PANE_COMMIT_RATIO = 0.28;
const FLICK_PX_PER_MS = 0.45;
const AXIS_SLOP_PX = 10;
const EDGE_GUARD_PX = 24;
const EDGE_RESISTANCE = 0.25;
const SLIDE_MS = 250;

type Gesture = {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  axis: 'pending' | 'x';
  dx: number;
  samples: { x: number; t: number }[];
};

type Stage = {
  readonly scrollTop: number;
  readonly targets: Readonly<Record<number, number>>;
  readonly visibleBottom: number;
  readonly paneTop: number;
};

export interface ProfileTabPanesProps {
  /** Content tabs in strip order, Home excluded (e.g. listen, tour, about). */
  readonly tabs: readonly ProfileContentTab[];
  readonly hasHome?: boolean;
  readonly footer?: ReactNode;
  /** The URL's tab; 'profile' and the first content tab share pane 0. */
  readonly activeTab: ProfilePrimaryTab;
  readonly onTabChange: (tab: ProfilePrimaryTab) => void;
  readonly renderTabBar: (
    litTab: ProfilePrimaryTab,
    onSelect: (tab: ProfilePrimaryTab) => void
  ) => ReactNode;
  readonly renderPane: (tab: ProfileContentTab, index: number) => ReactNode;
}

function TabBarSlot({
  render,
  litTab,
  onSelect,
}: Readonly<{
  render: ProfileTabPanesProps['renderTabBar'];
  litTab: ProfilePrimaryTab;
  onSelect: (tab: ProfilePrimaryTab) => void;
}>) {
  return render(litTab, onSelect);
}

export function ProfileTabPanes({
  tabs,
  hasHome = true,
  footer,
  activeTab,
  onTabChange,
  renderTabBar,
  renderPane,
}: Readonly<ProfileTabPanesProps>) {
  const reducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState(() => paneIndexOf(tabs, activeTab));
  const [homeLit, setHomeLit] = useState(activeTab === 'profile');
  const [stage, setStage] = useState<Stage | null>(null);
  const [incoming, setIncoming] = useState<number | null>(null);
  const savedScroll = useRef<Record<number, number>>({});
  const pendingScroll = useRef<number | 'fold' | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const stageRef = useRef<Stage | null>(null);
  const suppressClick = useRef(false);
  const lastScroll = useRef(0);
  const reported = useRef<ProfilePrimaryTab | null>(null);
  const pendingSlide = useRef<{ timer: number; target: number } | null>(null);
  const paneRef = useRef(pane);
  const movePane = useCallback((target: number) => {
    paneRef.current = target;
    setPane(target);
  }, []);

  const scroller = useCallback(
    () => (trackRef.current ? findScroller(trackRef.current) : null),
    []
  );
  const report = useCallback(
    (tab: ProfilePrimaryTab) => {
      reported.current = tab;
      onTabChange(tab);
    },
    [onTabChange]
  );

  /** The scrollTop at which a pane's top sits right under the stuck tabs. */
  const foldScroll = useCallback(() => {
    const track = trackRef.current;
    const root = scroller();
    if (!track || !root) return 0;
    const strip = root.querySelector<HTMLElement>('.profile-tab-strip');
    const stuck = strip
      ? (Number.parseFloat(getComputedStyle(strip).top) || 0) +
        strip.offsetHeight
      : 0;
    return Math.max(0, Math.round(contentTop(track, root) - stuck));
  }, [scroller]);

  const prepareStage = useCallback((): Stage | null => {
    const root = scroller();
    const track = trackRef.current;
    if (!root || !track) return null;
    const scrollTop = root.scrollTop;
    const fold = foldScroll();
    const folded = scrollTop >= fold - 1;
    const targets: Record<number, number> = {};
    tabs.forEach((_, index) => {
      targets[index] = folded
        ? Math.max(fold, savedScroll.current[index] ?? fold)
        : scrollTop;
    });
    const next: Stage = {
      scrollTop,
      targets,
      visibleBottom: scrollTop + root.clientHeight,
      paneTop: contentTop(track, root),
    };
    stageRef.current = next;
    setStage(next);
    return next;
  }, [foldScroll, scroller, tabs]);

  const setSlide = useCallback(
    (dx: number, animate: boolean) => {
      const slide = slideRef.current;
      if (!slide) return;
      slide.style.transition =
        animate && !reducedMotion
          ? `transform ${SLIDE_MS}ms var(--ease-out)`
          : 'none';
      slide.style.transform = dx === 0 ? '' : `translate3d(${dx}px, 0, 0)`;
    },
    [reducedMotion]
  );

  const paneDistance = useCallback(() => {
    const track = trackRef.current;
    const region = track?.parentElement;
    if (!track || !region) return 0;
    return (
      track.clientWidth +
      (Number.parseFloat(getComputedStyle(region).paddingLeft) || 0)
    );
  }, []);

  const commit = useCallback(
    (target: number) => {
      const root = scroller();
      if (root) savedScroll.current[paneRef.current] = root.scrollTop;
      pendingScroll.current = stageRef.current?.targets[target] ?? null;
      stageRef.current = null;
      setSlide(0, false);
      setIncoming(null);
      setStage(null);
      movePane(target);
      if (target === 0) setHomeLit(false);
      const tab = tabs[target];
      if (tab) report(tab);
    },
    [movePane, report, scroller, setSlide, tabs]
  );

  const slideTo = useCallback(
    (target: number) => {
      // A tap or swipe during a slide lands the slide first: one tab a push.
      const pending = pendingSlide.current;
      if (pending) {
        pendingSlide.current = null;
        window.clearTimeout(pending.timer);
        commit(pending.target);
        prepareStage();
        setIncoming(target);
      }
      const from = paneRef.current;
      if (target === from || target < 0 || target >= tabs.length) {
        setSlide(0, true);
        return;
      }
      if (reducedMotion) {
        commit(target);
        return;
      }
      setSlide((target > from ? -1 : 1) * paneDistance(), true);
      const timer = window.setTimeout(() => {
        pendingSlide.current = null;
        commit(target);
      }, SLIDE_MS);
      pendingSlide.current = { timer, target };
    },
    [commit, paneDistance, prepareStage, reducedMotion, setSlide, tabs.length]
  );

  // Links, back/forward and hydration land on their tab without a slide; a
  // Music link opens with Music lit and the header folded.
  useEffect(() => {
    if (activeTab === reported.current) return;
    reported.current = activeTab;
    const root = scroller();
    const target = paneIndexOf(tabs, activeTab);
    if (target !== paneRef.current && stageRef.current === null) {
      if (root) savedScroll.current[paneRef.current] = root.scrollTop;
      movePane(target);
    }
    setHomeLit(activeTab === 'profile');
    if (activeTab !== 'profile' && target === 0 && root) {
      if (root.scrollTop < HOME_LIT_MAX_SCROLL_PX) {
        root.scrollTop = foldScroll();
      }
    }
  }, [activeTab, foldScroll, movePane, scroller, tabs]);

  useLayoutEffect(() => {
    const root = scroller();
    if (root && pendingScroll.current !== null) {
      root.scrollTop =
        pendingScroll.current === 'fold' ? foldScroll() : pendingScroll.current;
      lastScroll.current = root.scrollTop;
    }
    pendingScroll.current = null;
  }, [activeTab, foldScroll, pane, scroller]);

  useEffect(() => {
    const initial = scroller();
    if (!initial) return;
    const onScroll = () => {
      const top = initial.scrollTop;
      if (top > HOME_LIT_MAX_SCROLL_PX) {
        const cover = initial.querySelector('.profile-featured-shelf-cover');
        const strip = initial.querySelector('.profile-tab-strip');
        if (
          !cover ||
          !strip ||
          cover.getBoundingClientRect().bottom <=
            strip.getBoundingClientRect().bottom
        ) {
          setHomeLit(false);
        }
      } else if (top <= 1 && lastScroll.current > 1 && paneRef.current === 0) {
        setHomeLit(true);
      }
      lastScroll.current = top;
    };
    onScroll();
    // Keep scroll frames free of layout reads on browsers with scrollend.
    const target = initial === document.scrollingElement ? document : initial;
    const event = 'onscrollend' in target ? 'scrollend' : 'scroll';
    target.addEventListener(event, onScroll, { passive: true });
    return () => target.removeEventListener(event, onScroll);
  }, [scroller]);

  const handleSelect = useCallback(
    (tab: ProfilePrimaryTab) => {
      const root = scroller();
      const behavior = reducedMotion ? 'auto' : 'smooth';
      if (tab === 'profile') {
        if (paneRef.current !== 0) {
          pendingScroll.current = 0;
          movePane(0);
        } else {
          root?.scrollTo?.({ top: 0, behavior });
        }
        setHomeLit(true);
        report('profile');
        return;
      }
      const target = paneIndexOf(tabs, tab);
      if (target === paneRef.current) {
        if (tab === 'listen' && root?.classList.contains('profile-viewport')) {
          pendingScroll.current = 'fold';
        } else if (target === 0 && root && root.scrollTop < foldScroll()) {
          root.scrollTo?.({ top: foldScroll(), behavior });
        }
        setHomeLit(false);
        report(tab);
        return;
      }
      prepareStage();
      if (reducedMotion) {
        commit(target);
        return;
      }
      setIncoming(target);
      requestAnimationFrame(() => slideTo(target));
    },
    [
      commit,
      foldScroll,
      movePane,
      prepareStage,
      report,
      reducedMotion,
      scroller,
      slideTo,
      tabs,
    ]
  );

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' || gesture.current || incoming !== null) {
      return;
    }
    const width = window.innerWidth;
    // iPhone's back swipe starts at the screen edge.
    if (
      event.clientX < EDGE_GUARD_PX ||
      event.clientX > width - EDGE_GUARD_PX
    ) {
      return;
    }
    if (scrollsSideways(event.target, event.currentTarget)) return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: 'pending',
      dx: 0,
      samples: [{ x: event.clientX, t: event.timeStamp }],
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (current.axis === 'pending') {
      if (Math.hypot(dx, dy) < AXIS_SLOP_PX) return;
      // Up-and-down scrolling wins any slanted drag.
      if (Math.abs(dx) <= Math.abs(dy) * 2) {
        gesture.current = null;
        return;
      }
      current.axis = 'x';
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // A pointer the browser no longer tracks; the drag still works.
      }
      prepareStage();
    }
    const from = paneRef.current;
    const hasNeighbor = dx < 0 ? from < tabs.length - 1 : from > 0;
    current.dx = hasNeighbor ? dx : dx * EDGE_RESISTANCE;
    current.samples = [
      ...current.samples.filter(sample => event.timeStamp - sample.t < 100),
      { x: event.clientX, t: event.timeStamp },
    ];
    setSlide(current.dx, false);
  };

  const endGesture = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (current.axis !== 'x') return;
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 400);
    const first = current.samples[0];
    const last = current.samples.at(-1);
    const elapsed = first && last ? last.t - first.t : 0;
    const moving = last ? event.timeStamp - last.t < 100 : false;
    const velocity =
      moving && first && last && elapsed > 0 ? (last.x - first.x) / elapsed : 0;
    const width = trackRef.current?.clientWidth ?? 1;
    const passed = Math.abs(current.dx) > width * PANE_COMMIT_RATIO;
    const flicked =
      Math.abs(velocity) > FLICK_PX_PER_MS &&
      Math.sign(velocity) === Math.sign(current.dx);
    const from = paneRef.current;
    const target =
      event.type === 'pointerup' && (passed || flicked)
        ? from + (current.dx < 0 ? 1 : -1)
        : from;
    if (target === from || target < 0 || target >= tabs.length) {
      setSlide(0, true);
      window.setTimeout(() => {
        stageRef.current = null;
        setStage(null);
      }, SLIDE_MS);
      return;
    }
    slideTo(target);
  };

  // A swipe that starts on a song or link never activates it.
  const onClickCapture = (event: ReactMouseEvent) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const litTab =
    hasHome && pane === 0 && homeLit
      ? 'profile'
      : (tabs[pane] ?? tabs[0] ?? 'about');
  const incomingSide = incoming === null ? 0 : Math.sign(incoming - pane) || 0;

  return (
    <>
      <TabBarSlot
        render={renderTabBar}
        litTab={litTab}
        onSelect={handleSelect}
      />
      <div
        ref={trackRef}
        // Even a short shelf must scroll far enough to fold the identity
        // header and keep adjacent panes aligned under the sticky tabs.
        className={
          hasHome
            ? 'relative min-w-0 shrink-0 touch-pan-y max-md:min-h-full'
            : 'relative min-w-0 touch-pan-y'
        }
        data-testid='profile-tab-panes'
        data-pane={tabs[pane]}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onClickCapture={onClickCapture}
      >
        <div ref={slideRef} className='relative min-w-0'>
          {tabs.map((tab, index) => {
            const isActive = index === pane;
            const side = Math.sign(index - pane);
            const isIncoming = index === incoming;
            if (!isActive && !isIncoming) {
              // Neighbours mount only while a drag or slide needs them.
              if (!stage || Math.abs(index - pane) > 1) return null;
              if (incomingSide !== 0 && side === incomingSide) return null;
            }
            const offset = stage
              ? stage.scrollTop - (stage.targets[index] ?? 0)
              : 0;
            const style: CSSProperties | undefined = isActive
              ? undefined
              : {
                  position: 'absolute',
                  top: 0,
                  left: `calc(${isIncoming ? incomingSide : side} * (100% + var(--page-pad)))`,
                  width: '100%',
                  overflow: 'hidden',
                  height: stage
                    ? Math.max(0, stage.visibleBottom - stage.paneTop - offset)
                    : 0,
                  transform: stage ? `translateY(${offset}px)` : undefined,
                };
            return (
              <section
                key={tab}
                aria-hidden={isActive ? undefined : true}
                inert={!isActive}
                className='min-w-0'
                data-testid={`profile-tab-pane-${tab}`}
                style={style}
              >
                {renderPane(tab, index)}
              </section>
            );
          })}
        </div>
        {footer}
      </div>
    </>
  );
}
