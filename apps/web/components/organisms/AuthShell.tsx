'use client';

// @coverage-via apps/web/tests/unit/components/organisms/AuthShell.flag.test.tsx

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import type { ReactNode, TouchEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePreviewPanelState } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { useComposerFocus } from '@/components/features/chat/Composer';
import { EntitySidebarShell } from '@/components/molecules/drawer/EntitySidebarShell';
import { SidebarCollapseButton } from '@/components/molecules/sidebar-collapse-button/SidebarCollapseButton';
import { SidebarProvider, useSidebar } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';
import { RuntimeUpdateProvider } from '@/components/shell/RuntimeUpdateProvider';
import { APP_ROUTES } from '@/constants/routes';
import { useRightPanel } from '@/contexts/RightPanelContext';
import {
  DashboardMobileTabs,
  MobileProfileLinks,
} from '@/features/dashboard/dashboard-nav/DashboardMobileTabs';
import { DashboardHeader } from '@/features/dashboard/organisms/DashboardHeader';
import { MobileProfileDrawer } from '@/features/dashboard/organisms/MobileProfileDrawer';
import { HeaderSearchFieldLazy } from '@/lib/app-shell/HeaderSearchFieldLazy';
import { allowsMobileShellSwipe } from '@/lib/app-shell/mobile-swipe-target';
import { PersistentAudioBarLazy } from '@/lib/app-shell/PersistentAudioBarLazy';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';
import type { AppShellSection } from '@/types/app-shell';
import type { DashboardBreadcrumbItem } from '@/types/dashboard';
import { AppShellFrame } from './AppShellFrame';
import { CardFailureDock, CardFailureProvider } from './CardFailureProvider';

// Keep the operator registry and its overflow menu out of customer routes.
// Retain server rendering so the operator bar is present on first paint.
const OperatorMobileNavigation = dynamic(() =>
  import('./OperatorMobileNavigation').then(
    module => module.OperatorMobileNavigation
  )
);

export interface AuthShellProps {
  readonly section: AppShellSection;
  readonly breadcrumbs: DashboardBreadcrumbItem[];
  readonly headerBadge?: ReactNode;
  readonly headerAction?: ReactNode;
  readonly railToggle?: ReactNode;
  readonly hasProfileRail?: boolean;
  readonly enableMobileSwipe?: boolean;
  readonly commandPaletteHeader?: ReactNode;
  readonly showMobileTabs?: boolean;
  readonly isTableRoute?: boolean;
  readonly isLyricsRoute?: boolean;
  /**
   * Chat routes lift the ambient gradient to the shell frame and render the
   * header with a transparent fill so the wash is full-bleed to the top of
   * the content panel (#13386).
   */
  readonly isChatRoute?: boolean;
  readonly onSidebarOpenChange?: (open: boolean) => void;
  readonly sidebarDefaultOpen?: boolean;
  /**
   * Streamed fallback render: AppShellFrame drops the live frame landmark
   * (`data-app-shell-frame`, `#main-content`) so a still-mounted fallback
   * cannot collide with the resolved shell (JOV-14936).
   */
  readonly framePlaceholder?: boolean;
  readonly children: ReactNode;
}

const SWIPE_DISTANCE = 72;
const SWIPE_INTENT_DISTANCE = 12;
const HORIZONTAL_DOMINANCE = 1.35;

function getSwipePane({
  openMobile,
  previewPanelState,
}: {
  openMobile: boolean;
  previewPanelState: { isOpen: boolean };
}) {
  if (openMobile) return 'sidebar';
  return previewPanelState.isOpen ? 'rail' : 'main';
}

function getContentClassName(showMobileTabs: boolean, isTableRoute: boolean) {
  if (!showMobileTabs) return undefined;
  return isTableRoute ? undefined : 'lg:pb-6';
}

function AuthShellInner({
  section,
  breadcrumbs,
  headerBadge,
  headerAction,
  railToggle,
  hasProfileRail = false,
  enableMobileSwipe = false,
  commandPaletteHeader,
  showMobileTabs = false,
  isTableRoute = false,
  isLyricsRoute = false,
  isChatRoute = false,
  framePlaceholder = false,
  children,
}: Readonly<Omit<AuthShellProps, 'children'> & { children: ReactNode }>) {
  const {
    isMobile,
    open: sidebarPinned,
    openMobile,
    setOpenMobile,
  } = useSidebar();
  const { isComposerFocused } = useComposerFocus();
  const rightPanel = useRightPanel();
  const previewPanelState = usePreviewPanelState();
  const isElectron = useIsElectronRuntime();
  const pathname = usePathname();
  const [contextRailPath, setContextRailPath] = useState<string | null>(null);
  const canSwipe =
    enableMobileSwipe && isMobile && !isElectron && !framePlaceholder;
  const usesMobileContextRail = canSwipe && !hasProfileRail;
  const closeContextRail = useCallback(() => setContextRailPath(null), []);
  useEffect(() => {
    if (!usesMobileContextRail || contextRailPath !== pathname)
      closeContextRail();
  }, [closeContextRail, contextRailPath, pathname, usesMobileContextRail]);
  const contextRail = useMemo(
    () => ({
      isOpen: contextRailPath !== null && contextRailPath === pathname,
      open: () => setContextRailPath(pathname),
      close: closeContextRail,
    }),
    [closeContextRail, contextRailPath, pathname]
  );
  const activePreviewPanel = usesMobileContextRail
    ? contextRail
    : previewPanelState;
  const mobileSwipe = useMemo(
    () =>
      canSwipe
        ? { openMobile, setOpenMobile, previewPanelState: activePreviewPanel }
        : undefined,
    [activePreviewPanel, canSwipe, openMobile, setOpenMobile]
  );
  const swipe = useRef<{
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly pane: ReturnType<typeof getSwipePane>;
    horizontalIntent: boolean;
  } | null>(null);

  function handleShellSwipeStart(event: TouchEvent<HTMLDivElement>) {
    swipe.current = null;
    if (!mobileSwipe || event.touches.length !== 1) return;

    const pane = getSwipePane(mobileSwipe);
    if (!allowsMobileShellSwipe(event.target, event.currentTarget, pane))
      return;

    const touch = event.touches[0];
    if (!touch) return;
    swipe.current = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      pane,
      horizontalIntent: false,
    };
  }

  function handleShellSwipeMove(event: TouchEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (!start || start.horizontalIntent) return;
    const touch = event.touches[0];
    if (!touch || event.touches.length !== 1 || touch.identifier !== start.id) {
      swipe.current = null;
      return;
    }
    const x = Math.abs(touch.clientX - start.x);
    const y = Math.abs(touch.clientY - start.y);
    if (Math.max(x, y) < SWIPE_INTENT_DISTANCE) return;
    // Once vertical scrolling owns the gesture, a later turn cannot open a pane.
    if (x <= y * HORIZONTAL_DOMINANCE) swipe.current = null;
    else start.horizontalIntent = true;
  }

  function handleShellSwipeEnd(event: TouchEvent<HTMLDivElement>) {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !mobileSwipe || event.touches.length > 0) return;
    const { setOpenMobile, previewPanelState } = mobileSwipe;
    const touch = event.changedTouches[0];
    if (
      !touch ||
      touch.identifier !== start.id ||
      start.pane !== getSwipePane(mobileSwipe)
    ) {
      return;
    }
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (
      Math.abs(x) < SWIPE_DISTANCE ||
      Math.abs(x) <= Math.abs(y) * HORIZONTAL_DOMINANCE
    )
      return;

    if (start.pane === 'sidebar') {
      if (x < 0) setOpenMobile(false);
    } else if (start.pane === 'rail') {
      if (x > 0) previewPanelState.close();
    } else if (x > 0) {
      setOpenMobile(true);
    } else {
      previewPanelState.open();
    }
  }

  // The desktop window-control row (DesktopTitlebar) owns the single canonical
  // left-sidebar toggle in Electron. Keep the initial client tree identical to
  // SSR; the runtime CSS hides the header slot before paint, and this hook
  // removes it after hydration without replacing the shell or losing drafts.
  // JOV-7207 requires this `isElectron ? null` assignment. The value stays a
  // stable flag so the header memo below is not busted by a new element.
  const sidebarTrigger =
    isMobile || isElectron ? null : !sidebarPinned ? true : null;

  const isInSettings = section === 'settings';
  const hideTopHeader = isInSettings || isLyricsRoute;
  const showCustomerMobileTabs =
    showMobileTabs && section !== 'ov' && section !== 'admin';
  const showProfileLinks =
    showCustomerMobileTabs && isMobile && pathname === APP_ROUTES.PRESENCE;
  // Account supplies its own back link. Other Settings routes still need tabs.
  const showBottomTabs =
    showCustomerMobileTabs &&
    !(isInSettings && pathname === APP_ROUTES.SETTINGS_ACCOUNT);
  const hasMobileBottomNav = section === 'ov' || showCustomerMobileTabs;

  // Memoize the sidebar so it doesn't re-render on breadcrumb/header changes.
  // The sidebar only depends on `section` — it shouldn't remount when
  // navigating between pages within the same section.
  const sidebar = useMemo(
    () => (
      <UnifiedSidebar
        headerOwnsCollapsedToggle
        section={section}
        variant={section === 'ov' ? 'ov' : 'jovie'}
      />
    ),
    [section]
  );

  // Memoize mobile bottom nav — stable across route changes
  const mobileBottomNav = useMemo(
    () =>
      section === 'ov' ? (
        <OperatorMobileNavigation />
      ) : showBottomTabs ? (
        <DashboardMobileTabs />
      ) : null,
    [section, showBottomTabs]
  );
  const audioPlayer = useMemo(() => <PersistentAudioBarLazy />, []);

  // Memoize the header element. AuthShellInner re-renders on every sidebar
  // context change (hover peek included); a rebuilt element would defeat the
  // AppShellFrame memo and re-render the whole header each time.
  const togglePreviewPanel = usesMobileContextRail
    ? contextRail.open
    : previewPanelState.toggle;
  const header = useMemo(
    () =>
      hideTopHeader ? (
        sidebarTrigger ? (
          <SidebarCollapseButton previewTrigger={false} />
        ) : null
      ) : (
        <DashboardHeader
          breadcrumbs={breadcrumbs}
          sidebarTrigger={
            sidebarTrigger ? (
              <SidebarCollapseButton previewTrigger={false} />
            ) : null
          }
          railToggle={railToggle}
          breadcrumbSuffix={headerBadge}
          action={
            showProfileLinks ? (
              <>
                {headerAction}
                <MobileProfileLinks />
              </>
            ) : (
              headerAction
            )
          }
          commandPaletteHeader={commandPaletteHeader}
          searchSurface={section === 'admin' ? null : <HeaderSearchFieldLazy />}
          mobileProfileSlot={
            // The rail toggle opens the same profile panel; render the
            // mobile fallback only when no rail toggle exists.
            section === 'ov' || section === 'admin' || railToggle ? null : (
              <MobileProfileDrawer
                onOpen={togglePreviewPanel}
                label={usesMobileContextRail ? 'Open Context Panel' : undefined}
              />
            )
          }
          showDivider={isTableRoute}
          transparent={isChatRoute}
        />
      ),
    [
      breadcrumbs,
      commandPaletteHeader,
      headerAction,
      showProfileLinks,
      headerBadge,
      hideTopHeader,
      isChatRoute,
      isTableRoute,
      railToggle,
      section,
      sidebarTrigger,
      togglePreviewPanel,
      usesMobileContextRail,
    ]
  );

  return (
    <RuntimeUpdateProvider>
      <CardFailureProvider
        enabled={
          section !== 'ov' &&
          (pathname === '/app' || pathname.startsWith('/app/')) &&
          pathname !== APP_ROUTES.SETTINGS_BILLING
        }
      >
        <div
          className='contents'
          onTouchStart={handleShellSwipeStart}
          onTouchMove={handleShellSwipeMove}
          onTouchEnd={handleShellSwipeEnd}
          onTouchCancel={() => {
            swipe.current = null;
          }}
        >
          <AppShellFrame
            brandVariant={section === 'ov' ? 'ov' : 'jovie'}
            containerClassName={
              showCustomerMobileTabs ? 'customer-phone-shell' : undefined
            }
            placeholder={framePlaceholder}
            sidebar={sidebar}
            header={header}
            // Ovie Home and dashboards share one flat shell canvas.
            chatAmbientGradient={isChatRoute && section !== 'ov'}
            main={children}
            mainDock={<CardFailureDock />}
            rightPanel={
              usesMobileContextRail ? (
                <>
                  {rightPanel}
                  <EntitySidebarShell
                    id='shell-mobile-context-rail'
                    isOpen={contextRail.isOpen}
                    title='Context'
                    ariaLabel='Context'
                    onClose={contextRail.close}
                    isEmpty
                    emptyMessage='No additional context for this screen.'
                  >
                    {null}
                  </EntitySidebarShell>
                </>
              ) : (
                rightPanel
              )
            }
            audioPlayer={audioPlayer}
            mobileBottomNav={mobileBottomNav}
            contentClassName={getContentClassName(
              hasMobileBottomNav,
              isTableRoute
            )}
            composerFocusActive={isComposerFocused && !isMobile}
          />
        </div>
      </CardFailureProvider>
    </RuntimeUpdateProvider>
  );
}

export function AuthShell(props: Readonly<AuthShellProps>) {
  const { onSidebarOpenChange, sidebarDefaultOpen, ...rest } = props;

  return (
    <SidebarProvider
      defaultOpen={sidebarDefaultOpen}
      onOpenChange={onSidebarOpenChange}
    >
      <AuthShellInner {...rest} />
    </SidebarProvider>
  );
}
