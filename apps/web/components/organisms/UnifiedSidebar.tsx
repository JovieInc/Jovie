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
import { HeaderSearchSurfaceFromContext } from '@/components/shell/HeaderSearchSurfaceFromContext';
import {
  SHELL_RAIL_ALLOCATION,
  SHELL_RAIL_LABEL,
} from '@/components/shell/rail-motion';
import { SidebarContextualIndex } from '@/components/shell/SidebarContextualIndex';
import { SidebarHeaderActions } from '@/components/shell/SidebarHeaderActions';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from '@/components/shell/SidebarNavItem';
import { SidebarSearchRow } from '@/components/shell/SidebarSearchRow';
import { SidebarDockStatusProvider } from '@/components/shell/sidebar-dock-status';
import { APP_ROUTES, isDemoRoutePath } from '@/constants/routes';
import {
  useShellContextualIndex,
  useShellSidebarOverride,
} from '@/contexts/ShellSidebarOverrideContext';
import { DashboardNav } from '@/features/dashboard/dashboard-nav';
import { ProfileCompletionCard } from '@/features/dashboard/molecules/ProfileCompletionCard';
import { useProfileData } from '@/hooks/useProfileData';
import { usesElectronPenTitlebarHeader } from '@/lib/app-shell/electron-pen-titlebar';
import type { BrandVariant } from '@/lib/brand/tokens';
import { readClaimVerification } from '@/lib/claim/claim-verification';
import { useIsElectronRuntime } from '@/lib/desktop/electron-bridge';
import { cn } from '@/lib/utils';
import type { AppShellSection } from '@/types/app-shell';
import { SidebarDockBridge } from './SidebarDockBridge';
import './UnifiedSidebar.css';

// Founder-only (OV) block: split out so creator routes never ship it.
const OperatorListsNav = dynamic(() =>
  import('./OperatorListsNav').then(module => module.OperatorListsNav)
);

// Only a creator with a claim downloads the claim card. Its own loading state
// keeps the rest of the shell on screen while it arrives.
const ClaimStatusLink = dynamic(
  () =>
    import('@/features/dashboard/molecules/ClaimStatusLink').then(
      module => module.ClaimStatusLink
    ),
  { loading: () => null }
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
  headerOwnsInbox,
  penRail,
  isRouteSidebar,
  isDemoRoute,
  routeBackHref = APP_ROUTES.DASHBOARD,
  routeBackLabel = 'Back to App',
  backInContent,
}: Readonly<{
  headerOwnsCollapsedToggle: boolean;
  /** Same derivation the nav uses to suppress its search-slot Home bell. */
  headerOwnsInbox: boolean;
  penRail: boolean;
  isRouteSidebar: boolean;
  isDemoRoute: boolean;
  routeBackHref?: string;
  routeBackLabel?: string;
  backInContent: boolean;
}>) {
  const { inboxNavigation, selectedProfile } = useDashboardData();

  return (
    <div className='flex w-full items-center' data-sidebar-brand-row='true'>
      <div
        className='min-w-0 flex-1'
        data-sidebar-brand-slot={isRouteSidebar ? undefined : ''}
      >
        {(() => {
          if (backInContent) return null;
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
          // Workspace sidebars: titlebar row only (bell, collapse). Account
          // and workspace switching live in the footer account row (JOV-17154).
          return null;
        })()}
      </div>
      <SidebarHeaderActions
        penRail={penRail}
        showActions={headerOwnsInbox && !isRouteSidebar}
        headerOwnsCollapsedToggle={headerOwnsCollapsedToggle}
        inboxNavigation={inboxNavigation}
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
    user,
    profileCompletion,
    claimStage,
    selectedProfile: dockProfile,
  } = useDashboardData();
  const claim = readClaimVerification(dockProfile?.settings);
  const sidebarOverride = useShellSidebarOverride();
  const registeredIndex = useShellContextualIndex();
  const { state, railPhase = state, isMobile } = useSidebar();
  // A contextual index needs the open desktop sidebar; folded or on a phone
  // the ordinary rail shows and the page keeps its own list.
  const contextualIndex =
    registeredIndex && !isMobile && railPhase !== 'closed'
      ? registeredIndex
      : null;
  const pathname = usePathname();
  const isDemoRoute = isDemoRoutePath(pathname);
  const isInSettings = section === 'settings';
  // /app/admin is the legacy operator surface. It keeps the pre-unification
  // rail: the nav's search slot owns the Home bell and the brand row renders
  // no inbox link, so the unified pen rail does not apply to it
  // (storybook-elevation.spec.ts: "legacy admin keeps its ... Home bell").
  const isLegacyAdminSection = section === 'admin';
  const isOperatorSection = isLegacyAdminSection || section === 'ov';
  const isRouteSidebar = isInSettings || sidebarOverride !== null;
  const penRail = !isMobile && !isLegacyAdminSection && !sidebarOverride;
  const backInContent = penRail && isInSettings;
  // One owner per surface: the nav suppresses its bell only where the brand
  // row actually renders the inbox link (see `showActions` below).
  const headerOwnsInbox = !isLegacyAdminSection;
  const isDesktop = useIsElectronRuntime();
  const hidePenSidebarHeader = usesElectronPenTitlebarHeader({
    isDesktop,
    penRail,
    isRouteSidebar,
    isDemoRoute,
  });

  const { profileHref } = useProfileData(section !== 'ov');
  const isSidebarCollapsed = railPhase === 'closed';
  // JOV-8137: the completion widget persists on every page's sidebar until
  // the profile hits 100%, then disappears. Missing data reads as complete.
  const showCreatorCards =
    !isOperatorSection && !isRouteSidebar && !isDemoRoute && !contextualIndex;
  const showProfileCompletionWidget =
    showCreatorCards && (profileCompletion?.percentage ?? 100) < 100;

  return (
    <Sidebar
      variant='sidebar'
      data-shell-rail-motion='left'
      data-pen-sidebar={penRail || undefined}
      collapsible='offcanvas'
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
            headerOwnsInbox={headerOwnsInbox}
            penRail={penRail}
            isRouteSidebar={isRouteSidebar}
            isDemoRoute={isDemoRoute}
            routeBackHref={sidebarOverride?.backHref}
            routeBackLabel={sidebarOverride?.backLabel}
            backInContent={backInContent}
          />
        </SidebarHeader>
        {backInContent ? (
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
              isRouteSidebar ? 'flex-1' : 'flex-auto shrink-0',
              penRail && 'pt-0'
            )}
          >
            <SidebarGroupContent className='flex min-h-0 flex-1 flex-col'>
              {penRail && !isRouteSidebar && !contextualIndex ? (
                <SidebarSearchRow />
              ) : null}
              {section === 'ov' ? (
                <DashboardNav
                  penRail={penRail}
                  headerOwnsInbox={headerOwnsInbox}
                  workspace='ov'
                  operatorLists={
                    <div data-testid='ov-operator-lists-slot'>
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
              ) : contextualIndex ? (
                <SidebarContextualIndex
                  search={contextualIndex.search}
                  nav={
                    <DashboardNav
                      penRail={penRail}
                      headerOwnsInbox={headerOwnsInbox}
                    />
                  }
                >
                  {contextualIndex.content}
                </SidebarContextualIndex>
              ) : (
                <DashboardNav
                  penRail={penRail}
                  headerOwnsInbox={headerOwnsInbox}
                >
                  {isDemoRoute && !penRail ? (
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
          {showCreatorCards &&
          !isSidebarCollapsed &&
          claimStage &&
          (claimStage !== 'approved' || dockProfile?.isPublic) ? (
            <ClaimStatusLink
              key={dockProfile?.id}
              stage={claimStage}
              paid={!!claim?.paidAt}
              badge={!!dockProfile?.isVerified}
              checkRefund={!!claim?.refundId}
              profileId={dockProfile?.id}
              handle={dockProfile?.usernameNormalized}
              avatar={dockProfile?.avatarUrl}
              sentAt={claim?.proofSentAt}
            />
          ) : null}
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
