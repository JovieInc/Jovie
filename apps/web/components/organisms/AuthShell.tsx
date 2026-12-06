'use client';

// @coverage-via apps/web/tests/unit/components/organisms/AuthShell.flag.test.tsx

import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { usePreviewPanelState } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { useComposerFocus } from '@/components/features/chat/Composer';
import { SidebarCollapseButton } from '@/components/molecules/sidebar-collapse-button/SidebarCollapseButton';
import { OPresenceProvider } from '@/components/organisms/o-presence/OPresenceProvider';
import { SidebarProvider, useSidebar } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';
import { RuntimeUpdateProvider } from '@/components/shell/RuntimeUpdateProvider';
import { useRightPanel } from '@/contexts/RightPanelContext';
import { DashboardHeader } from '@/features/dashboard/organisms/DashboardHeader';
import { DashboardMobileTabs } from '@/features/dashboard/organisms/DashboardMobileTabs';
import { MobileProfileDrawer } from '@/features/dashboard/organisms/MobileProfileDrawer';
import { HeaderSearchFieldLazy } from '@/lib/app-shell/HeaderSearchFieldLazy';
import { PersistentAudioBarLazy } from '@/lib/app-shell/PersistentAudioBarLazy';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';
import type { AppShellSection } from '@/types/app-shell';
import type { DashboardBreadcrumbItem } from '@/types/dashboard';
import { AppShellFrame } from './AppShellFrame';
import { OperatorMobileNavigation } from './OperatorMobileNavigation';

export interface AuthShellProps {
  readonly section: AppShellSection;
  readonly breadcrumbs: DashboardBreadcrumbItem[];
  readonly headerBadge?: ReactNode;
  readonly headerAction?: ReactNode;
  readonly railToggle?: ReactNode;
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
  commandPaletteHeader,
  showMobileTabs = false,
  isTableRoute = false,
  isLyricsRoute = false,
  isChatRoute = false,
  framePlaceholder = false,
  children,
}: Readonly<Omit<AuthShellProps, 'children'> & { children: ReactNode }>) {
  const { isMobile, open: sidebarPinned } = useSidebar();
  const { isComposerFocused } = useComposerFocus();
  const rightPanel = useRightPanel();
  const previewPanelState = usePreviewPanelState();
  const isElectron = useIsElectronRuntime();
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
  const hasMobileBottomNav = section === 'ov' || showCustomerMobileTabs;

  // Memoize the sidebar so it doesn't re-render on breadcrumb/header changes.
  // The sidebar only depends on `section` — it shouldn't remount when
  // navigating between pages within the same section.
  const sidebar = useMemo(
    () => (
      <UnifiedSidebar
        headerOwnsCollapsedToggle={!hideTopHeader}
        section={section}
        variant={section === 'ov' ? 'ov' : 'jovie'}
      />
    ),
    [section, hideTopHeader]
  );

  // Memoize mobile bottom nav — stable across route changes
  const mobileBottomNav = useMemo(
    () =>
      section === 'ov' ? (
        <OperatorMobileNavigation />
      ) : showCustomerMobileTabs ? (
        <DashboardMobileTabs />
      ) : null,
    [section, showCustomerMobileTabs]
  );
  const audioPlayer = useMemo(() => <PersistentAudioBarLazy />, []);

  // Memoize the header element. AuthShellInner re-renders on every sidebar
  // context change (hover peek included); a rebuilt element would defeat the
  // AppShellFrame memo and re-render the whole header each time.
  const togglePreviewPanel = previewPanelState.toggle;
  const header = useMemo(
    () =>
      hideTopHeader ? null : (
        <DashboardHeader
          breadcrumbs={breadcrumbs}
          sidebarTrigger={
            sidebarTrigger ? (
              <SidebarCollapseButton previewTrigger={false} />
            ) : null
          }
          railToggle={railToggle}
          breadcrumbSuffix={headerBadge}
          action={headerAction}
          commandPaletteHeader={commandPaletteHeader}
          searchSurface={
            section === 'ov' || section === 'admin' ? null : (
              <HeaderSearchFieldLazy />
            )
          }
          mobileProfileSlot={
            // The rail toggle opens the same profile panel; render the
            // mobile fallback only when no rail toggle exists.
            section === 'ov' || section === 'admin' || railToggle ? null : (
              <MobileProfileDrawer onOpen={togglePreviewPanel} />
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
      headerBadge,
      hideTopHeader,
      isChatRoute,
      isTableRoute,
      railToggle,
      section,
      sidebarTrigger,
      togglePreviewPanel,
    ]
  );

  return (
    <RuntimeUpdateProvider>
      <OPresenceProvider>
        <AppShellFrame
          brandVariant={section === 'ov' ? 'ov' : 'jovie'}
          placeholder={framePlaceholder}
          sidebar={sidebar}
          header={header}
          // Ovie Home and dashboards share one flat shell canvas.
          chatAmbientGradient={isChatRoute && section !== 'ov'}
          main={children}
          rightPanel={rightPanel}
          audioPlayer={audioPlayer}
          mobileBottomNav={mobileBottomNav}
          contentClassName={getContentClassName(
            hasMobileBottomNav,
            isTableRoute
          )}
          composerFocusActive={isComposerFocused && !isMobile}
        />
      </OPresenceProvider>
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
