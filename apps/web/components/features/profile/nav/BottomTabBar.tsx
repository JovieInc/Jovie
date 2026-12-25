'use client';

/**
 * Canonical tab strip for the public profile compact surface.
 *
 * The strip sits in the page under the identity header and above the first
 * card, and sticks to the top of the scroll region while the page scrolls
 * (Pen D9kdx; Tim, Dec 22, JOV-17936). It replaced the floating bottom dock,
 * so there is no bottom reservation and no fixed layer over the content.
 * Visibility is driven by the route config's `showBottomTabBar` field;
 * callers decide whether to render it. Component and test ids keep their
 * historical names so route manifests and specs stay stable.
 *
 * Spec: docs/public-profile-surface-spec.md §2
 *
 * Destinations (JOV-6198 shared contract), shown as icons with the word as
 * the accessible name (Tim, Dec 23, 8:26 PM PT: "Icons"):
 *   1. Home   (mode: profile) — House
 *   2. Music  (mode: listen), only when there is music — Music2
 *   3. Events (mode: tour), only when the profile has events — CalendarDays
 *   4. About  (mode: about) — UserRound
 * Get updates is an action, not a destination. Two, three or four tabs all
 * split the row into equal columns.
 *
 * The strip is clear at rest so it reads as part of the page, and takes a
 * flat scrim only while it is stuck over scrolled content. No divider line.
 *
 * A short 2px underline slides between tabs on a spring (transform only,
 * driven by motion values). No pill, no box, no bevel. Reduced motion snaps.
 */

import { PlainButton } from '@jovie/ui';
import {
  CalendarDays,
  House,
  type LucideIcon,
  Music2,
  UserRound,
} from 'lucide-react';
import { motion, useSpring, useTransform, useVelocity } from 'motion/react';
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import type { BottomTabKey } from '@/lib/profile/route-config';
import { cn } from '@/lib/utils';
import type { ProfilePrimaryTab } from '../contracts';
import { getVisibleProfileTabs } from './visible-profile-tabs';

const TAB_ICONS: Readonly<Record<BottomTabKey, LucideIcon>> = {
  profile: House,
  listen: Music2,
  tour: CalendarDays,
  about: UserRound,
};

/**
 * Lens travel spring. Damping ratio ~0.8: quick, a hint of overshoot, no
 * visible wobble. Units are % of one column, so the lens position never
 * depends on measured pixels.
 */
export const LENS_SPRING = Object.freeze({
  stiffness: 500,
  damping: 34,
  mass: 0.9,
});

/**
 * Velocity (column-% per second) at which the lens reaches its maximum
 * stretch. A one-tab hop peaks around a third of this, so short moves stay
 * almost round and long moves read as liquid.
 */
const LENS_STRETCH_VELOCITY = 2400;
const LENS_MAX_STRETCH_X = 1.14;
const LENS_MIN_SQUASH_Y = 0.92;

// ---------------------------------------------------------------------------
// Lens indicator
// ---------------------------------------------------------------------------

interface TabStripLensProps {
  readonly activeIndex: number;
  readonly columnCount: number;
  readonly reducedMotion: boolean;
}

function TabStripLens({
  activeIndex,
  columnCount,
  reducedMotion,
}: TabStripLensProps) {
  const isVisible = activeIndex >= 0;
  const wasVisible = useRef(isVisible);

  // useSpring only reads its initial value on mount; later moves go through
  // set/jump in the effect below.
  const position = useSpring(Math.max(activeIndex, 0) * 100, LENS_SPRING);
  const velocity = useVelocity(position);
  const x = useTransform(position, value => `${value}%`);
  const scaleX = useTransform(
    velocity,
    [-LENS_STRETCH_VELOCITY, 0, LENS_STRETCH_VELOCITY],
    [LENS_MAX_STRETCH_X, 1, LENS_MAX_STRETCH_X]
  );
  const scaleY = useTransform(
    velocity,
    [-LENS_STRETCH_VELOCITY, 0, LENS_STRETCH_VELOCITY],
    [LENS_MIN_SQUASH_Y, 1, LENS_MIN_SQUASH_Y]
  );

  useEffect(() => {
    if (!isVisible) {
      wasVisible.current = false;
      return;
    }
    const target = activeIndex * 100;
    // Snap when motion is reduced, and when the lens reappears (menu closed)
    // so it never slides in from a stale, invisible position.
    if (reducedMotion || !wasVisible.current) {
      position.jump(target);
    } else {
      position.set(target);
    }
    wasVisible.current = true;
  }, [activeIndex, isVisible, position, reducedMotion]);

  return (
    <motion.span
      aria-hidden='true'
      className='profile-tab-strip__lens'
      data-testid='profile-bottom-nav-indicator'
      data-active-index={isVisible ? activeIndex : undefined}
      data-visible={isVisible ? 'true' : 'false'}
      style={{
        width: `${100 / columnCount}%`,
        x,
        scaleX: reducedMotion ? 1 : scaleX,
        scaleY: reducedMotion ? 1 : scaleY,
      }}
    />
  );
}

/**
 * True while the strip is stuck under the top chrome. A 1px probe sits just
 * above the strip, inside it, so it leaves the scrollport (inset by the
 * sticky offset) exactly when the strip starts sticking.
 */
function useStuckToScrollTop(
  probeRef: RefObject<HTMLSpanElement | null>
): boolean {
  const [isStuck, setIsStuck] = useState(false);

  useEffect(() => {
    const probe = probeRef.current;
    if (!probe || typeof IntersectionObserver === 'undefined') return;
    const root = probe.closest<HTMLElement>(
      '[data-testid="profile-content-scroll"]'
    );
    const strip = probe.parentElement;
    const stickyTop = strip
      ? Number.parseFloat(getComputedStyle(strip).top) || 0
      : 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        setIsStuck(
          !entry.isIntersecting && entry.boundingClientRect.top < rootTop
        );
      },
      { root, rootMargin: `${-Math.round(stickyTop)}px 0px 0px 0px` }
    );
    observer.observe(probe);
    return () => observer.disconnect();
  }, [probeRef]);

  return isStuck;
}

// ---------------------------------------------------------------------------
// Tab cell
// ---------------------------------------------------------------------------

interface TabStripItemProps {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly isActive: boolean;
  readonly onSelect: () => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/** One destination: its icon on a full-height 44px cell, named by its word. */
function TabStripItem({
  icon: Icon,
  label,
  isActive,
  onSelect,
  onKeyDown,
}: TabStripItemProps) {
  return (
    <PlainButton
      type='button'
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        'profile-tab-strip__item relative flex h-full min-w-0 touch-manipulation items-center justify-center rounded-md transition-colors duration-subtle ease-subtle',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        isActive ? 'text-on-media' : 'text-on-media/60 hover:text-on-media/80'
      )}
      aria-current={isActive ? 'page' : undefined}
      aria-label={label}
      title={label}
    >
      <Icon
        aria-hidden='true'
        className='profile-tab-strip__icon size-5 shrink-0'
        strokeWidth={1.75}
      />
    </PlainButton>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface BottomTabBarProps {
  /**
   * Which destination is currently active.
   * Determines `aria-current="page"` and active colour on the tab button.
   */
  readonly activeTab: ProfilePrimaryTab;

  /**
   * When false, Events is omitted from the compact nav (JOV-14241).
   */
  readonly hasTourDates: boolean;

  /**
   * When false, Music is omitted: no releases and no streaming links, so the
   * tab would open an empty page (JOV-17936).
   */
  readonly hasMusic?: boolean;

  /**
   * When false, Home is omitted: no releases, so there is no shelf (JOV-17949).
   */
  readonly hasHome?: boolean;

  /** Retained for API compatibility. Fan-capture gates the action, not dests. */
  readonly showAlerts?: boolean;

  /**
   * Whether the header menu is currently open.
   */
  readonly isMenuOpen?: boolean;

  /** Called when the user taps a primary destination. */
  readonly onTabSelect: (mode: ProfilePrimaryTab) => void;

  /** Retained for API compatibility. Does not invent or hide destinations. */
  readonly showAlertsTab?: boolean;

  /** Optional extra className applied to the outermost wrapper. */
  readonly className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/** Left and right arrows move between the tabs (JOV-17936). */
function handleArrowKeys(
  event: KeyboardEvent<HTMLButtonElement>,
  tabs: readonly { readonly id: BottomTabKey }[],
  activeIndex: number,
  onTabSelect: (mode: ProfilePrimaryTab) => void
) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const step = event.key === 'ArrowRight' ? 1 : -1;
  const next = Math.min(tabs.length - 1, Math.max(0, activeIndex + step));
  const tab = tabs[next];
  if (!tab || next === activeIndex) return;
  event.preventDefault();
  onTabSelect(tab.id);
  event.currentTarget.parentElement
    ?.querySelectorAll<HTMLButtonElement>('button')
    [next]?.focus();
}

/**
 * Tab strip for the public profile compact surface. Every cell is a full 44px
 * hit target, drawn as an icon and named by its word.
 */
export function BottomTabBar({
  activeTab,
  hasTourDates,
  hasMusic = true,
  hasHome = true,
  showAlerts: _showAlerts = true,
  isMenuOpen = false,
  onTabSelect,
  showAlertsTab: _showAlertsTab = true,
  className,
}: BottomTabBarProps) {
  const visibleTabs = getVisibleProfileTabs({
    hasTourDates,
    hasMusic,
    hasHome,
  });
  const columnCount = visibleTabs.length;
  const reducedMotion = useReducedMotion();
  const probeRef = useRef<HTMLSpanElement>(null);
  const isStuck = useStuckToScrollTop(probeRef);
  const activeIndex = isMenuOpen
    ? -1
    : visibleTabs.findIndex(tab => tab.id === activeTab);

  return (
    <div
      className={cn('profile-tab-strip shrink-0', className)}
      data-testid='profile-tab-bar'
      data-stuck={isStuck ? 'true' : 'false'}
    >
      <span
        ref={probeRef}
        aria-hidden='true'
        className='profile-tab-strip__probe'
      />
      <nav
        aria-label='Profile Navigation'
        data-testid='profile-bottom-nav'
        className='profile-tab-strip__nav'
      >
        <div
          className='profile-tab-strip__grid relative grid h-11 items-center'
          style={{
            gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
          }}
        >
          <TabStripLens
            activeIndex={activeIndex}
            columnCount={columnCount}
            reducedMotion={reducedMotion}
          />
          {visibleTabs.map(tab => {
            const isActive = !isMenuOpen && tab.id === activeTab;

            return (
              <TabStripItem
                key={tab.id}
                icon={TAB_ICONS[tab.id]}
                label={tab.label}
                isActive={isActive}
                onSelect={() => onTabSelect(tab.id)}
                onKeyDown={event =>
                  handleArrowKeys(event, visibleTabs, activeIndex, onTabSelect)
                }
              />
            );
          })}
        </div>
      </nav>
    </div>
  );
}
