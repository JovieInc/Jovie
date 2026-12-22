'use client';

import { shortTooltipTitle } from '@jovie/copy/tooltip-copy';
import { ArrowUp, Download } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { banner } from '@/components/feedback/banner-store';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import type { WhatsNewEntry } from '@/lib/whats-new';

// Cards load on demand into slots that render at once, for the card FLIP.
// `loading` gives each card its own Suspense boundary. Without it a card that
// mounts after hydration suspends the whole shell and hides the open page.
const InstallBanner = dynamic(
  () => import('./InstallBanner').then(mod => ({ default: mod.InstallBanner })),
  { loading: () => null }
);
const DockUpdateCard = dynamic(
  () =>
    import('./SidebarDockCards').then(mod => ({ default: mod.DockUpdateCard })),
  { loading: () => null }
);
const DockWhatsNewCard = dynamic(
  () =>
    import('./SidebarDockCards').then(mod => ({
      default: mod.DockWhatsNewCard,
    })),
  { loading: () => null }
);

export interface SidebarDockStatus {
  readonly badges: ReactNode;
  readonly label: string;
}

export interface SidebarDockProps {
  readonly userId: string;
  readonly collapsed?: boolean;
  readonly penRail?: boolean;
  readonly enabled?: boolean;
  /** The desktop app's one update control; absent in web builds. */
  readonly updateControl?: SidebarDockUpdateControl;
  readonly release?: WhatsNewEntry | null;
  readonly install?: {
    readonly isIOS?: boolean;
    readonly onInstall: () => void;
    readonly onDismiss: () => void;
  };
  readonly children?: (status: SidebarDockStatus | undefined) => ReactNode;
  /** Called when the icon-rail status label changes, for a row elsewhere. */
  readonly onStatusChange?: (status: SidebarDockStatus | undefined) => void;
}

export interface SidebarDockUpdateControl {
  /** False while the updater has nothing to show. */
  readonly visible: boolean;
  /** Status for the notice bus and the collapsed rail's badge label. */
  readonly label: string | null;
  /** A failure outranks the other sidebar notices. */
  readonly urgent: boolean;
  readonly node: ReactNode;
  readonly onDismiss?: () => void;
}

export function sidebarDockSeenKey(userId: string): string {
  return `jovie.sidebarDock.${encodeURIComponent(userId)}.seenRelease`;
}

/** One owner for order, persistence and the icon-only user-menu status. */
export function SidebarDock({
  userId,
  collapsed = false,
  penRail = false,
  enabled = true,
  updateControl,
  release,
  install,
  children,
  onStatusChange,
}: SidebarDockProps) {
  const regionRef = useRef<HTMLElement>(null);
  const positions = useRef(new Map<string, number>());
  const measuredStack = useRef<string | null>(null);
  const reducedMotion = useReducedMotion();
  const [seen, setSeen] = useState<{ key: string; id: string | null } | null>(
    null
  );
  const key = sidebarDockSeenKey(userId);

  useEffect(() => {
    try {
      setSeen({ key, id: globalThis.localStorage.getItem(key) });
    } catch {
      setSeen({ key, id: null });
    }
  }, [key]);

  const showRelease = Boolean(
    enabled && userId && release && seen?.key === key && seen.id !== release.id
  );
  const updateLabel =
    enabled && updateControl?.visible ? updateControl.label : null;
  const updateUrgent = updateControl?.urgent ?? false;
  const showUpdate = Boolean(updateLabel);
  const activeNotice = useSyncExternalStore(
    banner.subscribe,
    banner.getActiveBanner,
    () => null
  );
  const noticePrefix = `sidebar:${userId}:`;
  useEffect(() => {
    const id = `${noticePrefix}update`;
    if (showUpdate && !collapsed && updateLabel)
      banner.show({
        id,
        title: updateLabel,
        priority: updateUrgent ? 1000 : 300,
        placement: 'sidebar',
      });
    return () => banner.dismiss(id);
  }, [noticePrefix, showUpdate, collapsed, updateLabel, updateUrgent]);
  useEffect(() => {
    const id = `${noticePrefix}release`;
    if (showRelease && !collapsed)
      banner.show({
        id,
        title: "What's new",
        priority: 100,
        placement: 'sidebar',
      });
    return () => banner.dismiss(id);
  }, [noticePrefix, showRelease, collapsed]);
  const hasInstall = enabled && Boolean(install);
  useEffect(() => {
    const id = `${noticePrefix}install`;
    if (hasInstall && !collapsed)
      banner.show({
        id,
        title: 'Install Jovie',
        priority: 0,
        placement: 'sidebar',
      });
    return () => banner.dismiss(id);
  }, [noticePrefix, hasInstall, collapsed]);
  const selected = (kind: string) =>
    activeNotice?.id === `${noticePrefix}${kind}`;
  const statusLabels = [
    showUpdate && updateLabel,
    // Tooltip copy rule: a short title only. The story lives on /changelog,
    // which the expanded What's new card links to.
    showRelease && `What's new: ${shortTooltipTitle(release?.title ?? '')}`,
    hasInstall && 'Install Jovie',
  ].filter(Boolean);

  // FLIP only the cards' paint positions. Footer geometry resolves locally;
  // the flex-1 nav retains its top edge and scroll position. Tokens own timing.
  // Measuring forces a layout, so it runs only when the card stack changes.
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    const stack = Array.from(
      region.querySelectorAll<HTMLElement>('[data-dock-slot]'),
      card => card.dataset.dockSlot
    ).join();
    if (stack === measuredStack.current) return;
    measuredStack.current = stack;
    const style = getComputedStyle(region);
    const duration = style.getPropertyValue('--duration-normal').trim();
    const milliseconds =
      Number.parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000);
    const next = new Map<string, number>();
    for (const card of region.querySelectorAll<HTMLElement>(
      '[data-dock-slot]'
    )) {
      const id = card.dataset.dockSlot ?? '';
      const top = card.getBoundingClientRect().top;
      next.set(id, top);
      const previous = positions.current.get(id);
      if (
        !reducedMotion &&
        milliseconds > 0 &&
        card.animate &&
        previous !== top
      ) {
        card.animate(
          previous === undefined
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { transform: `translateY(${previous - top}px)` },
                { transform: 'translateY(0)' },
              ],
          {
            duration: milliseconds,
            easing: style.getPropertyValue('--ease-out').trim() || 'linear',
          }
        );
      }
    }
    positions.current = next;
  });

  const returnFocus = () => {
    const region = regionRef.current;
    if (!region?.contains(document.activeElement)) return;
    requestAnimationFrame(() => {
      const target =
        region.querySelector<HTMLElement>('a[href],button:not(:disabled)') ??
        region.parentElement?.querySelector<HTMLElement>(
          '[data-slot="common-dropdown-trigger"]'
        );
      target?.focus({ preventScroll: true });
    });
  };
  const markSeen = () => {
    if (!release) return;
    setSeen({ key, id: release.id });
    try {
      globalThis.localStorage.setItem(key, release.id);
    } catch {
      /* In-memory dismissal still works. */
    }
  };

  const badgeStatus =
    collapsed && statusLabels.length
      ? {
          label: statusLabels.join(' · '),
          badges: (
            <span
              aria-hidden='true'
              data-dock-badges
              className='pointer-events-none absolute -right-1 -top-1 flex items-center rounded-full bg-sidebar text-primary-token ring-1 ring-sidebar-border'
            >
              {showUpdate ? (
                <ArrowUp data-dock-badge='update' className='size-2.5' />
              ) : null}
              {showRelease ? (
                <span
                  data-dock-badge='whats-new'
                  className='size-1.5 rounded-full bg-primary'
                />
              ) : null}
              {install ? (
                <Download data-dock-badge='install' className='size-2.5' />
              ) : null}
            </span>
          ),
        }
      : undefined;

  const statusRef = useRef(badgeStatus);
  useEffect(() => {
    statusRef.current = badgeStatus;
  });
  const statusLabel = badgeStatus?.label;
  useEffect(() => {
    onStatusChange?.(statusRef.current);
  }, [onStatusChange, statusLabel]);

  if (!enabled) return null;

  return (
    <>
      <section
        ref={regionRef}
        data-sidebar-dock='true'
        aria-label='Sidebar Dock'
        className={
          penRail && !collapsed
            ? 'sidebar-editorial-slot'
            : 'flex shrink-0 flex-col gap-1 overflow-visible px-3 pb-(--space-2-5) empty:pb-0'
        }
      >
        {!collapsed && showUpdate && selected('update') ? (
          <div data-dock-slot='update'>
            <DockUpdateCard
              penRail={penRail}
              onDismiss={
                updateControl?.onDismiss &&
                (() => {
                  returnFocus();
                  updateControl.onDismiss?.();
                })
              }
            >
              {updateControl?.node}
            </DockUpdateCard>
          </div>
        ) : null}
        {!collapsed && showRelease && release && selected('release') ? (
          <div data-dock-slot='whats-new'>
            <DockWhatsNewCard
              penRail={penRail}
              title={release.title}
              deck={
                release.summary.trim() !== release.title.trim()
                  ? release.summary.trim()
                  : undefined
              }
              onOpen={markSeen}
              onDismiss={() => {
                returnFocus();
                markSeen();
              }}
            />
          </div>
        ) : null}
        {!collapsed && install && selected('install') ? (
          <div data-dock-slot='install' data-dock-card='install'>
            <InstallBanner
              open
              onDismiss={() => {
                returnFocus();
                install.onDismiss();
              }}
              onCta={install.onInstall}
              title='Install Jovie'
              description={
                install.isIOS
                  ? 'In Safari, tap Share, then Add to Home Screen.'
                  : 'Open Jovie from your home screen.'
              }
              ctaLabel={install.isIOS ? 'Got it' : 'Install'}
            />
          </div>
        ) : null}
      </section>
      {children?.(badgeStatus)}
    </>
  );
}
