'use client';

// @coverage-via apps/web/tests/unit/components/organisms/DesktopTitlebar.test.tsx

import { PlainButton } from '@jovie/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname } from 'next/navigation';
import type { CSSProperties } from 'react';
import { useContext, useEffect } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { RailToggleButton } from '@/components/atoms/RailToggleButton';
import { useDesktopUpdateContext } from '@/components/organisms/desktop-update/DesktopUpdateProvider';
import { SidebarContext } from '@/components/organisms/sidebar/context';
import { useRuntimeUpdate } from '@/components/shell/RuntimeUpdateProvider';
import { SidebarInboxLink } from '@/components/shell/SidebarInboxLink';
import { APP_ROUTES, isDemoRoutePath } from '@/constants/routes';
import { useShellSidebarOverride } from '@/contexts/ShellSidebarOverrideContext';
import { usesElectronPenTitlebarHeader } from '@/lib/app-shell/electron-pen-titlebar';
import {
  type DesktopBuildIdentity,
  observeDesktopFullScreen,
  useDesktopBuildIdentity,
  useDesktopNavigation,
  useIsElectronRuntime,
} from '@/lib/desktop/electron-bridge';
import { cn } from '@/lib/utils';

const DESKTOP_CHANNEL_LABELS = {
  production: 'Stable',
  staging: 'Canary',
  local: 'Local',
} as const;

const DESKTOP_VERSION =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const STAGING_DESKTOP_VERSION = /^\d+\.\d+\.\d+-staging\.[1-9]\d*\.[1-9]\d*$/;
const FULL_SOURCE_REVISION = /^[0-9a-f]{40}$/;

type DesktopChannel = keyof typeof DESKTOP_CHANNEL_LABELS;

interface DesktopReleaseIdentityLabel {
  readonly ariaLabel: string;
  readonly provenance: 'identified' | 'unverified';
  readonly visibleLabel: string;
}

function isDesktopChannel(value: string | undefined): value is DesktopChannel {
  return value !== undefined && value in DESKTOP_CHANNEL_LABELS;
}

function isTrustedDesktopIdentity(
  identity: DesktopBuildIdentity | undefined
): identity is DesktopBuildIdentity {
  if (
    identity?.provenance !== 'verified' &&
    identity?.provenance !== 'development'
  ) {
    return false;
  }
  if (!isDesktopChannel(identity.channel)) return false;
  const validVersion =
    identity.channel === 'staging'
      ? STAGING_DESKTOP_VERSION.test(identity.version)
      : /^\d+\.\d+\.\d+$/.test(identity.version);
  if (!validVersion) return false;
  if (
    identity.sourceRevision !== null &&
    !FULL_SOURCE_REVISION.test(identity.sourceRevision)
  ) {
    return false;
  }
  if (identity.provenance === 'verified') {
    if (
      identity.channel === 'local' ||
      identity.sourceRevision === null ||
      identity.builtAt === null
    ) {
      return false;
    }
    const parsedBuiltAt = Date.parse(identity.builtAt);
    return (
      Number.isFinite(parsedBuiltAt) &&
      new Date(parsedBuiltAt).toISOString() === identity.builtAt
    );
  }
  return identity.builtAt === null;
}

function readDesktopReleaseIdentity(
  bridgeIdentity: DesktopBuildIdentity | undefined
): DesktopReleaseIdentityLabel {
  const trustedBridgeIdentity = isTrustedDesktopIdentity(bridgeIdentity)
    ? bridgeIdentity
    : undefined;
  const channel = trustedBridgeIdentity?.channel;
  const channelLabel = isDesktopChannel(channel)
    ? DESKTOP_CHANNEL_LABELS[channel]
    : 'Desktop';
  const version = trustedBridgeIdentity?.version;
  const hasVersion =
    typeof version === 'string' && DESKTOP_VERSION.test(version);
  const versionLabel = hasVersion ? version : 'Version Unknown';
  const sourceRevision = trustedBridgeIdentity?.sourceRevision ?? undefined;
  const hasSourceRevision =
    typeof sourceRevision === 'string' &&
    FULL_SOURCE_REVISION.test(sourceRevision);
  const sourceLabel = hasSourceRevision
    ? sourceRevision.slice(0, 7)
    : 'Unverified';
  const provenance =
    isDesktopChannel(channel) && hasVersion && hasSourceRevision
      ? 'identified'
      : 'unverified';

  return {
    ariaLabel: `${channelLabel} environment, version ${hasVersion ? version : 'unknown'}, source revision ${hasSourceRevision ? sourceRevision : 'unverified'}`,
    provenance,
    visibleLabel: `${channelLabel} · ${versionLabel} · ${sourceLabel}`,
  };
}

interface DesktopReleaseIdentityProps {
  readonly className?: string;
}

/** Secondary diagnostics label. Native and web revisions stay distinct. */
export function DesktopReleaseIdentity({
  className,
}: DesktopReleaseIdentityProps) {
  const isDesktop = useIsElectronRuntime();
  const identity = useDesktopBuildIdentity();
  const releaseIdentity = readDesktopReleaseIdentity(identity);
  if (!isDesktop) return null;
  return (
    <span
      aria-label={releaseIdentity.ariaLabel}
      className={cn(
        'pointer-events-none max-w-64 shrink truncate text-2xs font-medium tabular-nums text-tertiary-token',
        className
      )}
      data-provenance={releaseIdentity.provenance}
      data-testid='electron-release-identity'
      role='status'
      title={releaseIdentity.ariaLabel}
    >
      {releaseIdentity.visibleLabel}
    </span>
  );
}

/** Desktop-only controls share the page header's top row. */
export function DesktopTitlebar() {
  const isDesktop = useIsElectronRuntime();
  const pathname = usePathname();
  const sidebarOverride = useShellSidebarOverride();
  const inboxNavigation = useOptionalDashboardData()?.inboxNavigation;
  // useContext (not useSidebar) so this is safe outside SidebarProvider (e.g. demo shell)
  const sidebarCtx = useContext(SidebarContext);
  const isDemoRoute = isDemoRoutePath(pathname);
  const isInSettings = pathname.startsWith(APP_ROUTES.SETTINGS);
  const penRail =
    !sidebarCtx?.isMobile && !isDemoRoute && sidebarOverride === null;
  const showPenTitlebarBell = usesElectronPenTitlebarHeader({
    isDesktop,
    penRail,
    isRouteSidebar: isInSettings || sidebarOverride !== null,
    isDemoRoute,
  });
  const { canGoBack, canGoForward, goBack, goForward } = useDesktopNavigation();
  // The dock can restore a pending download from the bridge snapshot
  // before a legacy update event has fired in this window.
  const phase = useDesktopUpdateContext()?.state.state;
  const runtime = useRuntimeUpdate();
  const pending =
    phase === 'unsupported' || !phase
      ? runtime?.available
      : phase === 'available' || phase === 'downloading' || phase === 'ready';
  const sidebarOpen = sidebarCtx?.open === true;
  const toggleSidebar = sidebarCtx?.toggleSidebar;
  const isMobile = sidebarCtx?.isMobile === true;
  const sidebarToggleOpen = isMobile
    ? sidebarCtx?.openMobile === true
    : sidebarCtx?.state === 'open';

  // JOV-8940: macOS hides the native lights in full screen. Track the
  // native state so the shell collapses its traffic-light reserve while the
  // 44pt title row keeps its height. Outside Electron the flag stays off.
  useEffect(() => {
    const root = document.documentElement;
    // New shells own this before hydration; retain the observer for older binaries.
    if (root.dataset.electronFullscreenManaged === 'preload') return;
    if (!isDesktop) {
      delete root.dataset.electronFullscreen;
      return;
    }
    return observeDesktopFullScreen(isFullScreen => {
      root.dataset.electronFullscreen = isFullScreen ? 'true' : 'false';
    });
  }, [isDesktop]);

  return (
    <div
      data-electron-titlebar='true'
      data-main-header-inset={!sidebarOpen || isMobile ? 'true' : undefined}
      data-testid='electron-titlebar-row'
      data-electron-no-drag='true'
      style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
    >
      {isDesktop ? (
        <div
          data-testid='electron-titlebar-sidebar-cell'
          data-electron-no-drag='true'
          className='flex h-full w-full min-w-0 items-center'
          style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
          <div
            data-testid='electron-traffic-light-safe-area'
            data-electron-drag-region='true'
            className='w-(--electron-traffic-light-safe-width) me-(--electron-traffic-light-toggle-gap) shrink-0 self-stretch'
            style={{ WebkitAppRegion: 'drag' } as CSSProperties}
            aria-hidden='true'
          />
          {/* Single canonical sidebar toggle for Electron: the same rail
              control primitive the header uses in the browser. Buttons are
              no-drag via the Electron drag-region CSS.
              While the sidebar context has not mounted (streaming shell
              skeleton, provider-less hosts) the canonical control has no
              toggle to call. Render placeholder chrome instead of a disabled
              button: a disabled canonical control is unfocusable and inert,
              so it must not exist under the canonical test id. */}
          {toggleSidebar ? (
            <RailToggleButton
              side='left'
              controlsId='shell-left-rail'
              open={sidebarToggleOpen}
              pinned={isMobile ? sidebarCtx?.openMobile : sidebarCtx?.open}
              openLabel={
                sidebarCtx?.isPreview ? 'Pin sidebar' : 'Collapse sidebar'
              }
              previewTrigger={false}
              indicator={pending && !sidebarToggleOpen}
              closedLabel={
                pending ? 'Expand sidebar, update available' : 'Expand sidebar'
              }
              onToggle={toggleSidebar}
              className='size-7 shrink-0'
              dataTestId='electron-sidebar-toggle'
              iconTestId='electron-sidebar-toggle-icon'
            />
          ) : (
            <div
              aria-hidden='true'
              className='skeleton h-7 w-7 shrink-0 rounded-full'
            />
          )}
          <div
            data-testid='electron-nav-pill'
            className='ms-2.5 flex shrink-0 items-center gap-0.5'
            style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
          >
            <PlainButton
              type='button'
              onClick={goBack}
              disabled={!canGoBack}
              aria-label='Go Back'
              data-testid='electron-nav-back'
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-secondary-token',
                'transition-colors duration-subtle',
                'hover:bg-sidebar-accent hover:text-primary-token',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                'disabled:pointer-events-none disabled:opacity-30'
              )}
            >
              <ChevronLeft className='h-3.5 w-3.5' strokeWidth={2} />
            </PlainButton>
            <PlainButton
              type='button'
              onClick={goForward}
              disabled={!canGoForward}
              aria-label='Go Forward'
              data-testid='electron-nav-forward'
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-secondary-token',
                'transition-colors duration-subtle',
                'hover:bg-sidebar-accent hover:text-primary-token',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                'disabled:pointer-events-none disabled:opacity-30'
              )}
            >
              <ChevronRight className='h-3.5 w-3.5' strokeWidth={2} />
            </PlainButton>
          </div>
          <div
            data-testid='electron-titlebar-drag-strip'
            data-electron-drag-region='true'
            className='h-full min-w-0 flex-1 self-stretch'
            style={{ WebkitAppRegion: 'drag' } as CSSProperties}
            aria-hidden='true'
          />
          {showPenTitlebarBell && sidebarOpen ? (
            <div
              data-testid='electron-titlebar-inbox-bell'
              data-electron-no-drag='true'
              className={cn(
                'sidebar-pen-header-bell flex shrink-0 items-center',
                'pe-(--app-shell-sidebar-inset)'
              )}
              style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
            >
              <SidebarInboxLink availability={inboxNavigation} qualified />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
