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
 *   3. Events (mode: tour), only when the profile has events — Calendar
 *   4. About  (mode: about) — UserRound
 * Get Alerts is an action, not a destination.
 * On public phones the menu action shares the row, outside navigation.
 *
 * The active capsule travels between columns using a CSS transform.
 */

import { PlainButton } from '@jovie/ui';
import {
  Calendar,
  House,
  type LucideIcon,
  MoreHorizontal,
  Music2,
  UserRound,
} from 'lucide-react';
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { BottomTabKey } from '@/lib/profile/route-config';
import { cn } from '@/lib/utils';
import type { ProfilePrimaryTab } from '../contracts';
import { getVisibleProfileTabs } from './visible-profile-tabs';

const TAB_ICONS: Readonly<Record<BottomTabKey, LucideIcon>> = {
  profile: House,
  listen: Music2,
  tour: Calendar,
  about: UserRound,
};

const PHONE_FOLD_TOLERANCE_PX = 1;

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
        const above =
          !entry.isIntersecting && entry.boundingClientRect.top < rootTop;
        if (root?.closest('[data-public-phone]')) {
          const awayFromHome = root.scrollTop >= PHONE_FOLD_TOLERANCE_PX;
          setIsStuck(previous => awayFromHome && (above || previous));
        } else {
          setIsStuck(above);
        }
      },
      { root, rootMargin: `${-Math.round(stickyTop)}px 0px 0px 0px` }
    );
    observer.observe(probe);
    return () => observer.disconnect();
  }, [probeRef]);

  useEffect(() => {
    const strip = probeRef.current?.parentElement;
    const scroll = strip?.closest<HTMLElement>(
      '.profile-content-scroll-region'
    );
    if (!strip || !scroll) return;
    const phone = scroll.closest<HTMLElement>('[data-public-phone]');
    if (isStuck && phone) phone.dataset.dock = 'true';
    let frame: number | undefined;
    const onScroll = () => {
      if (!scroll.closest('[data-public-phone]')) return;
      if (scroll.scrollTop < PHONE_FOLD_TOLERANCE_PX) {
        setIsStuck(false);
      } else if (!isStuck && frame === undefined) {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          if (
            scroll.scrollTop >= PHONE_FOLD_TOLERANCE_PX &&
            strip.getBoundingClientRect().top -
              scroll.getBoundingClientRect().top <
              PHONE_FOLD_TOLERANCE_PX
          ) {
            setIsStuck(true);
          }
        });
      }
    };
    onScroll();
    scroll.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      scroll.removeEventListener('scroll', onScroll);
      if (phone) delete phone.dataset.dock;
    };
  }, [isStuck, probeRef]);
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

/** One destination: its icon on a full-height 48px cell, named by its word. */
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
        'profile-tab-strip__item relative flex h-full min-w-0 touch-manipulation items-center justify-center rounded-full transition-colors duration-subtle ease-subtle',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        isActive && 'profile-tabs-active'
      )}
      aria-current={isActive ? 'page' : undefined}
      aria-label={label}
      title={label}
    >
      <Icon
        aria-hidden='true'
        className='profile-tab-strip__icon size-5 shrink-0'
        strokeWidth={1.8}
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
   * Whether the profile menu is currently open.
   */
  readonly isMenuOpen?: boolean;
  readonly onOpenMenu?: () => void;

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
 * Tab strip for the public profile compact surface. Every cell is a full 48px
 * hit target, drawn as an icon and named by its word.
 */
export function BottomTabBar({
  activeTab,
  hasTourDates,
  hasMusic = true,
  hasHome = true,
  showAlerts: _showAlerts = true,
  isMenuOpen = false,
  onOpenMenu,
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

  const probeRef = useRef<HTMLSpanElement>(null);
  const isStuck = useStuckToScrollTop(probeRef);
  const activeIndex =
    isMenuOpen && !onOpenMenu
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
      <div className='profile-tab-strip__nav profile-tabs flex'>
        <nav
          aria-label='Profile Navigation'
          data-testid='profile-bottom-nav'
          className='min-w-0 basis-0'
          style={{ flexGrow: columnCount }}
        >
          <div
            className='profile-tab-strip__grid relative grid h-12 items-center'
            style={{
              gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
            }}
          >
            <span
              aria-hidden='true'
              className='profile-tabs-capsule'
              data-testid='profile-bottom-nav-indicator'
              data-active-index={activeIndex >= 0 ? activeIndex : undefined}
              data-visible={activeIndex >= 0 ? 'true' : 'false'}
              style={{
                width: `${100 / columnCount}%`,
                transform: `translateX(${Math.max(0, activeIndex) * 100}%)`,
              }}
            />
            {visibleTabs.map(tab => {
              const isActive = visibleTabs[activeIndex] === tab;

              return (
                <TabStripItem
                  key={tab.id}
                  icon={TAB_ICONS[tab.id]}
                  label={tab.label}
                  isActive={isActive}
                  onSelect={() => onTabSelect(tab.id)}
                  onKeyDown={event =>
                    handleArrowKeys(
                      event,
                      visibleTabs,
                      activeIndex,
                      onTabSelect
                    )
                  }
                />
              );
            })}
          </div>
        </nav>
        {onOpenMenu ? (
          <PlainButton
            type='button'
            className='flex h-12 min-w-0 flex-1 touch-manipulation items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-focus md:hidden'
            aria-label='Menu'
            aria-haspopup='dialog'
            aria-expanded={isMenuOpen}
            onClick={onOpenMenu}
          >
            <MoreHorizontal aria-hidden='true' className='size-5' />
          </PlainButton>
        ) : null}
      </div>
    </div>
  );
}
