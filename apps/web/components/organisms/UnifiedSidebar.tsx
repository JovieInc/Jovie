'use client';

// @coverage-via apps/web/tests/unit/components/organisms/UnifiedSidebar.header.test.tsx

import { ArrowLeft } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  useSidebar,
} from '@/components/organisms/sidebar';
import { SidebarIdentityGroup } from '@/components/organisms/sidebar-identity-group';
import { HeaderSearchSurfaceFromContext } from '@/components/shell/HeaderSearchSurfaceFromContext';
import {
  SHELL_RAIL_ALLOCATION,
  SHELL_RAIL_LABEL,
} from '@/components/shell/rail-motion';
import { SidebarHeaderActions } from '@/components/shell/SidebarHeaderActions';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from '@/components/shell/SidebarNavItem';
import { SidebarDockStatusProvider } from '@/components/shell/sidebar-dock-status';
import { APP_ROUTES, isDemoRoutePath } from '@/constants/routes';
import { useShellSidebarOverride } from '@/contexts/ShellSidebarOverrideContext';
import { DashboardNav } from '@/features/dashboard/dashboard-nav';
import { ProfileCompletionCard } from '@/features/dashboard/molecules/ProfileCompletionCard';
import { useProfileData } from '@/hooks/useProfileData';
import { usesElectronPenTitlebarHeader } from '@/lib/app-shell/electron-pen-titlebar';
import { resolveAppShellSetupMode } from '@/lib/app-shell/setup-mode-registry';
import { BRAND_WORDMARKS, type BrandVariant } from '@/lib/brand/tokens';
import { useIsElectronRuntime } from '@/lib/desktop/electron-bridge';
import { cn } from '@/lib/utils';
import type { AppShellSection } from '@/types/app-shell';
import { IdentitySwitcher } from './ProfileSwitcher';
import { SidebarDockBridge } from './SidebarDockBridge';
import './UnifiedSidebar.css';

// Founder-only (OV) block: split out so creator routes never ship it.
const OperatorListsNav = dynamic(() =>
  import('./OperatorListsNav').then(module => module.OperatorListsNav)
);

// Settings-only search/profile/auth code is not initial operator route JS.
// Keep default SSR so direct Settings entries retain their navigation content.
const SettingsNavigation = dynamic(() =>
  import('./SettingsSidebarNav').then(module => module.SettingsNavigation)
);

export interface UnifiedSidebarProps {
  readonly section: AppShellSection;
  /** Brand skin for the shell chrome. 'ov' is the internal/admin skin (JOV-4083). */
  readonly variant?: BrandVariant;
  /** Only transfer the collapsed browser action when a header is present. */
  readonly headerOwnsCollapsedToggle?: boolean;
}

/** Logo (clean header) or back button for settings/library */
function SidebarHeaderNav({
  headerOwnsCollapsedToggle,
  penRail,
  isRouteSidebar,
  isOperatorSection,
  canSwitchWorkspaces,
  hasMultipleIdentities,
  isDemoRoute,
  variant = 'jovie',
  routeBackHref = APP_ROUTES.DASHBOARD,
  routeBackLabel = 'Back to App',
  hidePenSidebarHeader = false,
}: Readonly<{
  headerOwnsCollapsedToggle: boolean;
  penRail: boolean;
  isRouteSidebar: boolean;
  isOperatorSection: boolean;
  canSwitchWorkspaces: boolean;
  hasMultipleIdentities: boolean;
  isDemoRoute: boolean;
  variant?: BrandVariant;
  routeBackHref?: string;
  routeBackLabel?: string;
  hidePenSidebarHeader?: boolean;
}>) {
  const { inboxNavigation, selectedProfile } = useDashboardData();

  return (
    <div className='flex w-full items-center' data-sidebar-brand-row='true'>
      {/* Keep the canonical brand painted; only its labels and secondary
          actions stage out. The icon and toggle both fit the 52px rail. */}
      {/* The rail's header row keeps only the collapse control. */}
      <div
        className='min-w-0 flex-1'
        data-sidebar-brand-slot={isRouteSidebar ? undefined : ''}
      >
        {(() => {
          if (
            penRail &&
            (isRouteSidebar || (!canSwitchWorkspaces && !hasMultipleIdentities))
          )
            return null;
          if (isRouteSidebar) {
            return (
              <div className='flex w-full items-center gap-2'>
                <Link
                  href={routeBackHref}
                  prefetch={false}
                  aria-label={routeBackLabel}
                  className={cn(
                    'focus-ring-themed inline-flex h-6 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-sidebar-item-foreground transition-[background,border-color,color] duration-normal ease-interactive hover:bg-sidebar-accent/55 hover:text-sidebar-item-foreground focus-visible:bg-sidebar-accent/55 focus-visible:text-sidebar-item-foreground [font-weight:var(--font-weight-nav)]',
                    'group-data-[collapsible=icon]:size-7 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0'
                  )}
                >
                  <ArrowLeft
                    className='size-3.5 text-sidebar-item-icon'
                    aria-hidden='true'
                  />
                  <span className={cn('truncate', SHELL_RAIL_LABEL)}>
                    {routeBackLabel}
                  </span>
                </Link>
              </div>
            );
          }
          if (isDemoRoute) {
            return (
              <div className='flex h-7 w-full items-center'>
                <span
                  className={cn(
                    'truncate flex-1 text-left text-app tracking-tight text-sidebar-item-foreground [font-weight:var(--font-weight-nav)]',
                    SHELL_RAIL_LABEL
                  )}
                >
                  {selectedProfile?.displayName ?? 'Demo'}
                </span>
              </div>
            );
          }
          if (hasMultipleIdentities && !isOperatorSection) {
            return <IdentitySwitcher />;
          }
          // Clean header: text only. The one O in the sidebar docks in the
          // footer (SidebarOPresence), so no skin draws a glyph up here and
          // the icon rail keeps only the collapse control.
          return (
            <div className='flex h-7 w-full items-center'>
              <span
                className={cn(
                  'truncate text-app tracking-tight text-sidebar-item-foreground [font-weight:var(--font-weight-nav)]',
                  SHELL_RAIL_LABEL
                )}
              >
                {BRAND_WORDMARKS[variant]}
              </span>
            </div>
          );
        })()}
      </div>
      <SidebarHeaderActions
        penRail={penRail}
        showActions={
          (penRail || !isRouteSidebar) && !isOperatorSection && !isDemoRoute
        }
        headerOwnsCollapsedToggle={headerOwnsCollapsedToggle}
        inboxNavigation={inboxNavigation}
        titlebarOwnsBell={hidePenSidebarHeader}
      />
    </div>
  );
}

/**
 * UnifiedSidebar - Single sidebar component for all post-auth sections
 *
 * Header shows workspace identity, navigation owns attention and update state,
 * and one footer identity group owns creator identity and Public Profile access.
 */
export function UnifiedSidebar({
  section,
  variant = 'jovie',
  headerOwnsCollapsedToggle = false,
}: UnifiedSidebarProps) {
  const {
    identities,
    isAdmin: canSwitchWorkspaces,
    user,
    profileCompletion,
    selectedProfile: dockProfile,
  } = useDashboardData();
  const sidebarOverride = useShellSidebarOverride();
  const { state: sidebarState, isMobile } = useSidebar();
  const pathname = usePathname();
  const setupMode = resolveAppShellSetupMode(pathname);
  const isDemoRoute = isDemoRoutePath(pathname);
  const isInSettings = section === 'settings';
  const isOperatorSection = section === 'admin' || section === 'ov';
  const isRouteSidebar = isInSettings || sidebarOverride !== null;
  const hasMultipleIdentities = identities.length >= 2;
  const penRail =
    !isMobile && !isOperatorSection && !isDemoRoute && !sidebarOverride;
  const isDesktop = useIsElectronRuntime();
  const hidePenSidebarHeader = usesElectronPenTitlebarHeader({
    isDesktop,
    penRail,
    isRouteSidebar,
    isOperatorSection,
    isDemoRoute,
  });

  const { profileHref } = useProfileData(section !== 'ov');
  const isSidebarCollapsed = sidebarState === 'closed';
  // JOV-8137: the completion widget persists on every page's sidebar until
  // the profile hits 100%, then disappears. Missing data reads as complete.
  const showProfileCompletionWidget =
    !isOperatorSection &&
    !isRouteSidebar &&
    !isDemoRoute &&
    !setupMode?.hideProfileCompletionWidget &&
    (profileCompletion?.percentage ?? 100) < 100;

  return (
    <Sidebar
      variant='sidebar'
      data-shell-rail-motion='left'
      data-pen-sidebar={penRail || undefined}
      collapsible='icon'
      className={cn(
        'bg-base',
        '[--sidebar-width:var(--app-shell-sidebar-width)]',
        // The left rail owns its internal label/icon staging while
        // AppShellFrame owns the adjacent main-plane allocation (#4522).
        SHELL_RAIL_ALLOCATION,
        // OV brand skin: class-based token override, same mechanism as `.dark`
        // (see design-system.css → OV MODE). Zero layout impact.
        variant === 'ov' && 'ov-mode'
      )}
    >
      <SidebarDockStatusProvider>
        <SidebarHeader
          data-electron-drag-region='true'
          // Same height as the content header, so the logo row and the page
          // title share one center line (Tim, Nov 14: the 64px header sat the
          // brand row 12px below "Home").
          // Every sidebar (customer, route and operator) uses the one unified
          // header-height token (founder lock 2026-09-25).
          className={cn(
            'relative justify-center gap-0 px-(--app-shell-sidebar-inset) group-data-[collapsible=icon]:px-0',
            'h-(--app-shell-header-height) shrink-0 py-0.5',
            hidePenSidebarHeader && 'sidebar-pen-electron-titlebar-header'
          )}
        >
          <SidebarHeaderNav
            headerOwnsCollapsedToggle={headerOwnsCollapsedToggle}
            penRail={penRail}
            isRouteSidebar={isRouteSidebar}
            isOperatorSection={isOperatorSection}
            canSwitchWorkspaces={canSwitchWorkspaces}
            hasMultipleIdentities={hasMultipleIdentities}
            isDemoRoute={isDemoRoute}
            variant={variant}
            routeBackHref={sidebarOverride?.backHref}
            routeBackLabel={sidebarOverride?.backLabel}
            hidePenSidebarHeader={hidePenSidebarHeader}
          />
        </SidebarHeader>
        {!penRail && (
          <div
            data-sidebar-top-identity=''
            className='shrink-0 border-b border-subtle [&_[data-slot=common-dropdown-trigger]]:min-h-8'
          >
            <SidebarIdentityGroup
              calm={!isRouteSidebar}
              profileHref={section === 'ov' ? undefined : profileHref}
              showAccountMenu={!isInSettings}
              label={section === 'ov' ? 'Account' : undefined}
            />
          </div>
        )}
        {penRail && isInSettings ? (
          <div className='shrink-0 px-(--app-shell-sidebar-inset) group-data-[collapsible=icon]:px-0'>
            <Link
              href={APP_ROUTES.DASHBOARD}
              prefetch={false}
              className={cn(
                getSidebarNavRowClassName({ calm: true }),
                'sidebar-pen-entry sidebar-pen-action'
              )}
            >
              <ArrowLeft
                className={getSidebarNavIconClassName({ calm: true })}
                aria-hidden='true'
              />
              <span className={SHELL_RAIL_LABEL}>Back to App</span>
            </Link>
          </div>
        ) : null}

        <SidebarContent className='min-h-0 flex-1 overflow-anchor-none px-0 pb-(--space-2-5) pt-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'>
          <SidebarGroup
            className={cn(
              'flex min-h-0 flex-col pb-1',
              // Primary links keep their intrinsic height beside setup cards;
              // SidebarContent scrolls the combined content on short screens.
              isOperatorSection || isRouteSidebar
                ? 'flex-1'
                : 'flex-auto shrink-0',
              penRail && 'pt-0'
            )}
          >
            <SidebarGroupContent className='flex min-h-0 flex-1 flex-col'>
              {section === 'ov' ? (
                <DashboardNav
                  penRail={penRail}
                  headerOwnsInbox={false}
                  workspace='ov'
                  operatorLists={
                    <div
                      hidden={sidebarState === 'closed' && !isMobile}
                      data-testid='ov-operator-lists-slot'
                    >
                      <OperatorListsNav pathname={pathname} />
                    </div>
                  }
                />
              ) : isInSettings ? (
                <div
                  className={cn(
                    'flex flex-1 flex-col overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                    !penRail && 'pt-1'
                  )}
                >
                  <SettingsNavigation pathname={pathname} section={section} />
                </div>
              ) : sidebarOverride ? (
                sidebarOverride.content
              ) : setupMode?.hidePrimaryNavigation ? (
                <div
                  className='flex flex-1 flex-col'
                  data-testid='setup-shell-sidebar'
                />
              ) : (
                <DashboardNav
                  penRail={penRail}
                  headerOwnsInbox={!isDemoRoute && !isOperatorSection}
                >
                  {isDemoRoute ? (
                    <HeaderSearchSurfaceFromContext className='w-full max-w-none sm:w-full lg:w-full' />
                  ) : null}
                </DashboardNav>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
          {/* JOV-8137: the completion widget persists on every page's sidebar
        until the profile hits 100% — it hides itself once complete. */}
          {showProfileCompletionWidget ? (
            <div
              className='group-data-[collapsible=icon]:hidden px-(--app-shell-sidebar-inset)'
              data-testid='sidebar-profile-completion'
            >
              <ProfileCompletionCard />
            </div>
          ) : null}
        </SidebarContent>

        <SidebarFooter
          className={cn(
            'mt-auto gap-0 px-0',
            penRail ? 'py-0' : 'border-t border-subtle py-(--space-1)'
          )}
        >
          <SidebarDockBridge
            userId={user?.id ?? ''}
            penRail={penRail}
            profileHref={profileHref}
            userState={{ hasClaimedHandle: Boolean(dockProfile?.username) }}
            collapsed={isSidebarCollapsed}
            oHref={section === 'ov' ? APP_ROUTES.ADMIN_CHAT : APP_ROUTES.CHAT}
            variant={variant}
          />
        </SidebarFooter>
      </SidebarDockStatusProvider>
    </Sidebar>
  );
}
