'use client';

// @coverage-via apps/web/components/organisms/AuthShellWrapper.search-state.test.tsx
import { TooltipProvider } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PreviewPanelProvider } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { ComposerFocusProvider } from '@/components/features/chat/Composer';
import { ErrorBoundary } from '@/components/providers/ErrorBoundary';
import { ArtistProfileRailToggle } from '@/components/shell/ArtistProfileRailToggle';
import { APP_ROUTES } from '@/constants/routes';
import { FounderDoorProvider } from '@/contexts/FounderDoorContext';
import {
  HeaderActionsProvider,
  useHeaderActions,
} from '@/contexts/HeaderActionsContext';
import {
  KeyboardShortcutsProvider,
  useKeyboardShortcuts,
} from '@/contexts/KeyboardShortcutsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { ShellSidebarOverrideProvider } from '@/contexts/ShellSidebarOverrideContext';
import {
  type TableMeta,
  TableMetaContext,
  TableMetaProvider,
  useTableMeta,
} from '@/contexts/TableMetaContext';
import { RightRailKeyboardHandler } from '@/hooks/RightRailKeyboardHandler';
import { useAuthRouteConfig } from '@/hooks/useAuthRouteConfig';
import { useDashboardShortcuts } from '@/hooks/useDashboardShortcuts';
import { useGlobalShortcutActions } from '@/hooks/useGlobalShortcutActions';
import { useSidebarPreferencePersist } from '@/hooks/useSidebarPreferencePersist';
import { useAppShellPrimaryFocus } from '@/lib/app-shell/useAppShellPrimaryFocus';
import { OPERATOR_SEQUENCE_SHORTCUTS } from '@/lib/ovie/operator-commands';
import type { AppShellMode } from '@/types/app-shell';
import { AuthShell } from './AuthShell';
import { CommandPalette, CommandPaletteMainSurface } from './CommandPalette';
import {
  PendingShellContext,
  type PendingShellRoute,
  usePendingShell,
} from './PendingShellContext';

export { TableMetaProvider, usePendingShell, useTableMeta };

const KeyboardShortcutsSheet = dynamic(
  () =>
    import('./keyboard-shortcuts-sheet').then(
      module => module.KeyboardShortcutsSheet
    ),
  { ssr: false }
);

export interface AuthShellWrapperProps {
  readonly mode?: AppShellMode;
  readonly isWorkspaceLocked?: boolean;
  readonly persistSidebarCollapsed?: (collapsed: boolean) => Promise<void>;
  readonly sidebarDefaultOpen?: boolean;
  readonly previewPanelDefaultOpen?: boolean;
  /** Streamed fallback: keep the live frame landmark off the placeholder shell. */
  readonly framePlaceholder?: boolean;
  readonly children: ReactNode;
}

/**
 * KeyboardShortcutsHandler - Handles keyboard shortcuts with access to context
 */
function KeyboardShortcutsHandler({ mode }: Readonly<{ mode: AppShellMode }>) {
  const { open, isOpen } = useKeyboardShortcuts();
  useDashboardShortcuts({
    onOpenShortcutsModal: open,
    ...(mode === 'ov' ? { shortcuts: OPERATOR_SEQUENCE_SHORTCUTS } : {}),
  });
  useGlobalShortcutActions();
  return isOpen ? <KeyboardShortcutsSheet /> : null;
}

/**
 * AuthShellWrapperInner - Inner component with access to HeaderActionsContext
 */
function AuthShellWrapperInner({
  mode,
  isWorkspaceLocked = false,
  persistSidebarCollapsed,
  sidebarDefaultOpen,
  previewPanelDefaultOpen,
  framePlaceholder = false,
  children,
}: Readonly<{
  mode: AppShellMode;
  isWorkspaceLocked?: boolean;
  persistSidebarCollapsed?: AuthShellWrapperProps['persistSidebarCollapsed'];
  sidebarDefaultOpen?: boolean;
  previewPanelDefaultOpen?: boolean;
  framePlaceholder?: boolean;
  children: ReactNode;
}>) {
  const config = useAuthRouteConfig(mode);
  const pathname = usePathname();
  // Warm client navigation can stream `framePlaceholder` again while essential
  // shell data refetches. Keep the live `data-app-shell-frame` landmark once
  // the resolved shell has painted (MDF-004 / shell-route-health).
  const [shellFrameLive, setShellFrameLive] = useState(!framePlaceholder);
  useLayoutEffect(() => {
    if (!framePlaceholder) {
      setShellFrameLive(true);
    }
  }, [framePlaceholder]);
  const effectiveFramePlaceholder = framePlaceholder && !shellFrameLive;
  useAppShellPrimaryFocus({ enabled: !effectiveFramePlaceholder });
  const headerActions = useHeaderActions();
  const [pendingShellRoute, setPendingShellRoute] =
    useState<PendingShellRoute>(null);
  const pendingShellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // TableMeta state for audience/creators tables
  const [tableMeta, setTableMeta] = useState<TableMeta>({
    rowCount: null,
    toggle: null,
  });

  // Preview panel data hydration is available on dashboard routes and artist-profile settings
  const previewEnabled =
    config.section === 'dashboard' || config.isProfileSettings;
  // Profile settings opens the companion on desktop the same way the
  // dashboard does. A scope round trip (Account, then browser Back) resets
  // the rail to closed; defaultOpen is what opens it again. The page-level
  // opener runs first and loses to that reset. JOV-7150 still keeps chat closed.
  const shouldDefaultOpenPreviewPanel =
    !config.isChatRoute &&
    Boolean(previewPanelDefaultOpen) &&
    (config.section === 'dashboard' || config.isProfileSettings);
  // Chat gets its own rail scope: entering chat always starts with the
  // profile rail closed — it only opens from an explicit action
  // (rail toggle, `]`, or the ?panel=profile deep link). JOV-7150.
  const previewPanelScope = config.isChatRoute
    ? 'chat'
    : config.isProfileSettings
      ? 'artist-profile-settings'
      : 'app-shell';

  const showArtistProfileRailToggle =
    previewEnabled &&
    !config.isDemoRoute &&
    (config.isChatRoute || pathname === APP_ROUTES.DASHBOARD);

  // Route-owned header actions remain available, while global update state is
  // rendered once by UnifiedSidebar's notification region.
  // Wrap page-injected header elements in ErrorBoundary so a throwing badge/action
  // degrades gracefully (renders nothing + toast) instead of crashing the shell.
  // Memoized so an unrelated wrapper render keeps the header props stable
  // and the memoized header element in AuthShell is reused.
  const rawHeaderAction = headerActions.headerActions ?? null;
  const headerAction = useMemo(
    () =>
      rawHeaderAction ? (
        <ErrorBoundary fallback={null}>{rawHeaderAction}</ErrorBoundary>
      ) : null,
    [rawHeaderAction]
  );

  // Header badge from context (shown after breadcrumb on left side)
  const rawHeaderBadge = headerActions.headerBadge ?? null;
  const headerBadge = useMemo(
    () =>
      rawHeaderBadge ? (
        <ErrorBoundary fallback={null}>{rawHeaderBadge}</ErrorBoundary>
      ) : null,
    [rawHeaderBadge]
  );

  const railToggle = useMemo(
    () => (showArtistProfileRailToggle ? <ArtistProfileRailToggle /> : null),
    [showArtistProfileRailToggle]
  );

  // Stable handler (or undefined, so useSidebarCookieState manages internal
  // state). The cookie is written synchronously on toggle; the database write
  // is debounced so a burst of toggles costs one server action, after the
  // rail has settled.
  const handleSidebarOpenChange = useSidebarPreferencePersist(
    persistSidebarCollapsed
  );

  const clearPendingShell = useCallback((route?: PendingShellRoute) => {
    setPendingShellRoute(current =>
      route && current !== route ? current : null
    );
    if (pendingShellTimerRef.current) {
      clearTimeout(pendingShellTimerRef.current);
      pendingShellTimerRef.current = null;
    }
  }, []);

  const showPendingShell = useCallback(
    (route: Exclude<PendingShellRoute, null>) => {
      setPendingShellRoute(route);
      if (pendingShellTimerRef.current) {
        clearTimeout(pendingShellTimerRef.current);
      }

      pendingShellTimerRef.current = setTimeout(() => {
        setPendingShellRoute(activeRoute =>
          activeRoute === route ? null : activeRoute
        );
        pendingShellTimerRef.current = null;
      }, 10_000);
    },
    []
  );

  useEffect(
    () => () => {
      if (pendingShellTimerRef.current) {
        clearTimeout(pendingShellTimerRef.current);
        pendingShellTimerRef.current = null;
      }
    },
    []
  );

  // Memoize context value to prevent unnecessary re-renders
  // setTableMeta is a stable useState setter, so we exclude it from deps
  const tableMetaContextValue = useMemo(
    () => ({ tableMeta, setTableMeta }),

    [tableMeta]
  );
  const pendingShellContextValue = useMemo(
    () => ({
      clearPendingShell,
      pendingShellRoute,
      showPendingShell,
    }),
    [clearPendingShell, pendingShellRoute, showPendingShell]
  );
  const shellChildren = (
    <div className='relative flex h-full min-h-0 flex-col'>
      {isWorkspaceLocked ? (
        children
      ) : (
        <>
          {/* Search hides the route and suspends its effects without losing
              selection/drafts. Locking removes this entire retained boundary. */}
          <Activity
            mode={headerActions.isCommandPaletteOpen ? 'hidden' : 'visible'}
          >
            {children}
          </Activity>
          {headerActions.isCommandPaletteOpen ? (
            <CommandPaletteMainSurface />
          ) : null}
        </>
      )}
      {pendingShellRoute === 'releases' ? (
        <div
          aria-live='polite'
          className='absolute inset-0 z-10 flex items-start justify-center bg-page/96 px-4 py-6 sm:px-6'
          data-testid='releases-shell-ready'
          role='status'
        >
          <div className='w-full max-w-3xl rounded-2xl border border-(--app-shell-frame-seam) bg-[color-mix(in_oklab,var(--app-shell-content-surface)_96%,var(--linear-bg-surface-0))] px-4 py-4 shadow-[0_16px_40px_rgba(0,0,0,0.16)] sm:px-5'>
            <div className='flex items-center justify-between gap-4'>
              <div>
                <p className='text-sm font-semibold tracking-tighter text-primary-token'>
                  Opening Releases
                </p>
                <p className='mt-1 text-sm text-secondary-token'>
                  Preparing your release workspace.
                </p>
              </div>
              <div
                aria-hidden='true'
                className='h-2.5 w-24 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--app-shell-frame-seam)_78%,transparent)]'
              >
                <div className='h-full w-1/2 animate-pulse rounded-full bg-primary-token/65' />
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  return (
    <TableMetaContext.Provider value={tableMetaContextValue}>
      <PendingShellContext.Provider value={pendingShellContextValue}>
        <ComposerFocusProvider>
          <RightPanelProvider>
            <PreviewPanelProvider
              defaultOpen={shouldDefaultOpenPreviewPanel}
              enabled={previewEnabled}
              scope={previewPanelScope}
            >
              <RightRailKeyboardHandler />
              <AuthShell
                section={config.section}
                breadcrumbs={config.breadcrumbs}
                headerBadge={headerBadge}
                headerAction={headerAction}
                railToggle={railToggle}
                enableMobileSwipe={!config.isDemoRoute && !isWorkspaceLocked}
                hasProfileRail={
                  showArtistProfileRailToggle || config.isProfileSettings
                }
                commandPaletteHeader={headerActions.commandPaletteHeader}
                showMobileTabs={config.showMobileTabs}
                isTableRoute={config.isTableRoute}
                isLyricsRoute={config.isLyricsRoute}
                isChatRoute={config.isChatRoute}
                hideHeaderSearch={config.isSetupShellRoute}
                onSidebarOpenChange={handleSidebarOpenChange}
                sidebarDefaultOpen={sidebarDefaultOpen}
                framePlaceholder={effectiveFramePlaceholder}
              >
                {shellChildren}
              </AuthShell>
            </PreviewPanelProvider>
          </RightPanelProvider>
        </ComposerFocusProvider>
      </PendingShellContext.Provider>
    </TableMetaContext.Provider>
  );
}

/**
 * AuthShellWrapper - Client wrapper using routing hook to render AuthShell
 *
 * This component:
 * 1. Uses useAuthRouteConfig hook to get all routing-based configuration
 * 2. Provides HeaderActionsProvider, PreviewPanelProvider, KeyboardShortcutsProvider, and TableMetaContext
 * 3. Renders AuthShell with configuration from the hook
 * 4. Allows pages to override header actions via HeaderActionsContext
 * 5. Handles keyboard navigation shortcuts (G then X pattern)
 *
 * Separates routing concerns (hook) from layout (AuthShell).
 */
export function AuthShellWrapper({
  mode = 'customer',
  isWorkspaceLocked = false,
  persistSidebarCollapsed,
  sidebarDefaultOpen,
  previewPanelDefaultOpen,
  framePlaceholder,
  children,
}: Readonly<AuthShellWrapperProps>) {
  return (
    <TooltipProvider>
      <KeyboardShortcutsProvider>
        <FounderDoorProvider>
          <HeaderActionsProvider>
            <ShellSidebarOverrideProvider>
              <AuthShellWrapperInner
                mode={mode}
                isWorkspaceLocked={isWorkspaceLocked}
                persistSidebarCollapsed={persistSidebarCollapsed}
                sidebarDefaultOpen={sidebarDefaultOpen}
                previewPanelDefaultOpen={previewPanelDefaultOpen}
                framePlaceholder={framePlaceholder}
              >
                {children}
              </AuthShellWrapperInner>
              <KeyboardShortcutsHandler mode={mode} />
              {!isWorkspaceLocked ? <CommandPalette /> : null}
            </ShellSidebarOverrideProvider>
          </HeaderActionsProvider>
        </FounderDoorProvider>
      </KeyboardShortcutsProvider>
    </TooltipProvider>
  );
}
