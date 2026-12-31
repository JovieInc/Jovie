import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense, ViewTransition } from 'react';
import { UnavailablePage } from '@/components/UnavailablePage';
import { APP_ROUTES } from '@/constants/routes';
import { ImpersonationBannerWrapper } from '@/features/admin/ImpersonationBannerWrapper';
import { OperatorBannerWrapper } from '@/features/admin/OperatorBannerWrapper';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { shouldRenderOperatorChrome } from '@/lib/app-shell/workspaces';
import { getUserBanStatus } from '@/lib/auth/ban-check';
import { getFreshAuth } from '@/lib/auth/cached';
import { AvailabilitySnapshotProvider } from '@/lib/availability/AvailabilitySnapshotProvider';
import type { AvailabilitySnapshot } from '@/lib/availability/doors';
import { getRegisteredDoorSnapshot } from '@/lib/availability/server';
import { captureError } from '@/lib/error-tracking';
import { AppFlagProvider } from '@/lib/flags/client';
import { resolveAppShellRouteFlagNames } from '@/lib/flags/route-snapshots';
import { getAppFlagsSnapshot } from '@/lib/flags/server';
import { getOviePrivacyLockState } from '@/lib/ovie/privacy-lock/server';
import { HydrateClient } from '@/lib/queries';
import { getDehydratedState } from '@/lib/queries/server';
import { withTimeout } from '@/lib/resilience/primitives';
import { throwIfRedirect } from '@/lib/utils/redirect-error';
import { MoneyVisibilityProvider } from '@/lib/workspace-lock/money-visibility';
import {
  isMoneyHiddenCookieValue,
  MONEY_HIDDEN_COOKIE,
} from '@/lib/workspace-lock/workspace-lock';
import type { AppShellMode } from '@/types/app-shell';
import { DashboardLoadTracker } from './DashboardLoadTracker';
import { DashboardShellPrivacyBoundary } from './DashboardShellPrivacyBoundary';
import { setSidebarCollapsed } from './dashboard/actions';
import {
  getDashboardData,
  getDashboardShellData,
  type ServerDashboardData,
} from './dashboard/actions/dashboard-data';
import { projectDashboardShellData } from './dashboard/dashboard-shell-data';
import { ProfileCompletionRedirect } from './ProfileCompletionRedirect';
import {
  shouldDefaultOpenShellPreview,
  shouldRedirectToOnboarding,
  shouldUseEssentialShellData,
} from './shell-route-matches';

type AppFlagsSnapshot = Awaited<ReturnType<typeof getAppFlagsSnapshot>>;
type CookieStore = Awaited<ReturnType<typeof cookies>>;
type ShellCookieReader = Pick<CookieStore, 'get'>;
type WorkspacePayload = readonly [
  ServerDashboardData,
  AppFlagsSnapshot,
  AvailabilitySnapshot,
];

function shellStreamingFallbackCookies(): ShellCookieReader {
  return {
    get: () => undefined,
  };
}

/**
 * Placeholder shell data so essential routes can paint the route main (e.g.
 * chat composer) before workspace DAL finishes. needsOnboarding stays false so
 * we do not bounce to /start while the real read is in flight (JOV-14776).
 */
function essentialShellPlaceholder(userId: string): ServerDashboardData {
  return {
    user: { id: userId },
    creatorProfiles: [],
    selectedProfile: null,
    needsOnboarding: false,
    sidebarCollapsed: false,
    hasSocialLinks: false,
    hasMusicLinks: false,
    isAdmin: false,
    tippingStats: {
      tipClicks: 0,
      qrTipClicks: 0,
      linkTipClicks: 0,
      tipsSubmitted: 0,
      totalReceivedCents: 0,
      monthReceivedCents: 0,
    },
    profileCompletion: {
      percentage: 0,
      completedCount: 0,
      totalCount: 0,
      steps: [],
      profileIsLive: false,
    },
  };
}

function shellStreamingFallback({
  userId,
  pathname,
  mode,
  sidebarDefaultOpen,
  children,
}: {
  readonly userId: string;
  readonly pathname: string | null;
  readonly mode: AppShellMode;
  readonly sidebarDefaultOpen: boolean;
  readonly children: React.ReactNode;
}) {
  const useEssentialShell = shouldUseEssentialShellData(pathname);
  return renderShellFrame({
    userId,
    pathname,
    mode,
    dashboardData: essentialShellPlaceholder(userId),
    initialFlags: {},
    availability: {},
    cookieStore: shellStreamingFallbackCookies(),
    sidebarDefaultOpenOverride: sidebarDefaultOpen,
    initiallyLocked: false,
    privacyEnabled: false,
    lockedUntil: null,
    useEssentialShell,
    framePlaceholder: true,
    children,
  });
}

function renderShellFrame({
  userId,
  pathname,
  mode,
  dashboardData,
  initialFlags,
  availability,
  cookieStore,
  sidebarDefaultOpenOverride,
  initiallyLocked,
  privacyEnabled,
  lockedUntil,
  useEssentialShell,
  framePlaceholder,
  children,
}: {
  readonly userId: string;
  readonly pathname: string | null;
  readonly mode: AppShellMode;
  readonly dashboardData: ServerDashboardData | null;
  readonly initialFlags: AppFlagsSnapshot;
  readonly availability: AvailabilitySnapshot;
  readonly cookieStore: ShellCookieReader;
  readonly sidebarDefaultOpenOverride?: boolean;
  readonly initiallyLocked: boolean;
  readonly privacyEnabled: boolean;
  readonly lockedUntil: string | null;
  readonly useEssentialShell: boolean;
  readonly framePlaceholder: boolean;
  readonly children: React.ReactNode;
}) {
  const showOperatorChrome = shouldRenderOperatorChrome(mode, {
    isAdmin: mode === 'ov' || Boolean(dashboardData?.isAdmin),
  });
  const moneyHidden = isMoneyHiddenCookieValue(
    cookieStore.get(MONEY_HIDDEN_COOKIE)?.value
  );
  const sidebarCookie = cookieStore.get('sidebar:state');
  const sidebarDefaultOpen =
    sidebarDefaultOpenOverride ??
    (sidebarCookie
      ? sidebarCookie.value !== 'false'
      : !dashboardData?.sidebarCollapsed);
  const privacyBoundaryKey = JSON.stringify([
    mode,
    userId,
    privacyEnabled,
    initiallyLocked,
    lockedUntil,
  ]);

  const shellContents = (
    <div className='h-full'>
      <DashboardShellPrivacyBoundary
        key={privacyBoundaryKey}
        mode={mode}
        userId={userId}
        dashboardData={
          dashboardData ? projectDashboardShellData(dashboardData) : null
        }
        initiallyLocked={initiallyLocked}
        privacyEnabled={privacyEnabled}
        lockedUntil={lockedUntil}
        persistSidebarCollapsed={setSidebarCollapsed}
        sidebarDefaultOpen={sidebarDefaultOpen}
        framePlaceholder={framePlaceholder}
        previewPanelDefaultOpen={shouldDefaultOpenShellPreview(
          pathname,
          useEssentialShell
        )}
        unlockedShellChrome={
          initiallyLocked ? null : (
            <>
              <OperatorBannerWrapper isAdmin={showOperatorChrome} />
              <ImpersonationBannerWrapper />
              <DashboardLoadTracker
                pathname={pathname}
                userId={userId}
                held={dashboardData?.selectedProfile?.isPublic === false}
              />
              {!framePlaceholder && <ProfileCompletionRedirect />}
            </>
          )
        }
      >
        {initiallyLocked ? null : (
          <ViewTransition
            enter='jovie-crossfade'
            exit='jovie-crossfade'
            default='none'
          >
            {children}
          </ViewTransition>
        )}
      </DashboardShellPrivacyBoundary>
    </div>
  );

  const dehydratedState =
    initiallyLocked || useEssentialShell ? undefined : getDehydratedState();

  return (
    <HydrateClient state={dehydratedState}>
      <AppFlagProvider initialFlags={initialFlags}>
        <AvailabilitySnapshotProvider snapshot={availability}>
          <MoneyVisibilityProvider hidden={moneyHidden}>
            {shellContents}
          </MoneyVisibilityProvider>
        </AvailabilitySnapshotProvider>
      </AppFlagProvider>
    </HydrateClient>
  );
}

/**
 * Resolves essential workspace data inside an inner Suspense boundary so the
 * route main can paint from the placeholder fallback first (charter: network
 * must not hold the UI hostage).
 */
export async function EssentialShellReady({
  workspacePromise,
  userId,
  pathname,
  mode,
  cookieStore,
  privacyEnabled,
  lockedUntil,
  children,
}: {
  readonly workspacePromise: Promise<WorkspacePayload>;
  readonly userId: string;
  readonly pathname: string | null;
  readonly mode: AppShellMode;
  readonly cookieStore: CookieStore;
  readonly privacyEnabled: boolean;
  readonly lockedUntil: string | null;
  readonly children: React.ReactNode;
}) {
  let dashboardData: ServerDashboardData;
  let initialFlags: AppFlagsSnapshot;
  let availability: AvailabilitySnapshot;
  try {
    [dashboardData, initialFlags, availability] = await workspacePromise;
  } catch (error) {
    throwIfRedirect(error);
    void captureError('App shell workspace load failed', error, { pathname });
    return (
      <PageErrorState message='Failed to load your workspace. Please refresh the page.' />
    );
  }

  if (
    shouldRedirectToOnboarding(pathname) &&
    dashboardData.needsOnboarding &&
    !dashboardData.dashboardLoadError
  ) {
    redirect(APP_ROUTES.START);
  }

  return renderShellFrame({
    userId,
    pathname,
    mode,
    dashboardData,
    initialFlags,
    availability,
    cookieStore,
    initiallyLocked: false,
    privacyEnabled,
    lockedUntil,
    useEssentialShell: true,
    framePlaceholder: false,
    children,
  });
}

/**
 * Async server component that fetches dashboard data,
 * then wraps children in the required providers.
 *
 * Exported sync wrapper keeps layout AppShellSkeleton first-boot only (MDF-004).
 */
export function DashboardShellContent({
  userId,
  pathname,
  mode,
  sidebarDefaultOpen = true,
  children,
}: {
  readonly userId: string;
  readonly pathname: string | null;
  readonly mode: AppShellMode;
  readonly sidebarDefaultOpen?: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={shellStreamingFallback({
        userId,
        pathname,
        mode,
        sidebarDefaultOpen,
        children,
      })}
    >
      <DashboardShellContentAsync
        userId={userId}
        pathname={pathname}
        mode={mode}
        sidebarDefaultOpen={sidebarDefaultOpen}
      >
        {children}
      </DashboardShellContentAsync>
    </Suspense>
  );
}

export async function DashboardShellContentAsync({
  userId,
  pathname,
  mode,
  sidebarDefaultOpen,
  children,
}: {
  readonly userId: string;
  readonly pathname: string | null;
  readonly mode: AppShellMode;
  readonly sidebarDefaultOpen: boolean;
  readonly children: React.ReactNode;
}) {
  const useEssentialShell = shouldUseEssentialShellData(pathname);
  const cookieStorePromise = cookies();

  const banStatusPromise = getUserBanStatus(userId);
  banStatusPromise.catch(() => {});

  let initiallyLocked = false;
  let privacyEnabled = false;
  let lockedUntil: string | null = null;
  if (mode === 'ov') {
    try {
      const auth = await getFreshAuth();
      if (!auth.userId || !auth.sessionId) {
        initiallyLocked = true;
      } else {
        const privacy = await getOviePrivacyLockState({
          userId: auth.userId,
          sessionId: auth.sessionId,
        });
        privacyEnabled = privacy.enabled;
        initiallyLocked = privacy.enabled && privacy.locked;
        lockedUntil = privacy.unlockedUntil;
        if (privacy.enabled && !lockedUntil) initiallyLocked = true;
      }
    } catch {
      initiallyLocked = true;
    }
  }

  const workspacePromise = initiallyLocked
    ? null
    : withTimeout(
        Promise.all([
          useEssentialShell
            ? getDashboardShellData(userId)
            : getDashboardData(),
          getAppFlagsSnapshot({
            userId,
            flagNames: resolveAppShellRouteFlagNames(pathname),
          }),
          getRegisteredDoorSnapshot(),
        ]),
        { timeoutMs: 10_000, context: 'App shell workspace data' }
      );
  workspacePromise?.catch(() => {});

  const [banStatus, cookieStore] = await Promise.all([
    banStatusPromise,
    cookieStorePromise,
  ]);

  if (banStatus.isBanned) {
    return <UnavailablePage />;
  }

  if (useEssentialShell && workspacePromise) {
    return (
      <Suspense
        fallback={renderShellFrame({
          userId,
          pathname,
          mode,
          dashboardData: essentialShellPlaceholder(userId),
          initialFlags: {},
          availability: {},
          cookieStore,
          initiallyLocked: false,
          privacyEnabled,
          lockedUntil,
          useEssentialShell: true,
          framePlaceholder: true,
          children,
        })}
      >
        <EssentialShellReady
          workspacePromise={workspacePromise}
          userId={userId}
          pathname={pathname}
          mode={mode}
          cookieStore={cookieStore}
          privacyEnabled={privacyEnabled}
          lockedUntil={lockedUntil}
        >
          {children}
        </EssentialShellReady>
      </Suspense>
    );
  }

  let dashboardData: ServerDashboardData | null = null;
  let initialFlags: AppFlagsSnapshot = {};
  let availability: AvailabilitySnapshot = {};
  if (workspacePromise) {
    try {
      [dashboardData, initialFlags, availability] = await workspacePromise;
    } catch (error) {
      throwIfRedirect(error);
      void captureError('App shell workspace load failed', error, { pathname });
      return (
        <PageErrorState message='Failed to load your workspace. Please refresh the page.' />
      );
    }
  }

  if (
    shouldRedirectToOnboarding(pathname) &&
    dashboardData?.needsOnboarding &&
    !dashboardData.dashboardLoadError
  ) {
    redirect(APP_ROUTES.START);
  }

  return renderShellFrame({
    userId,
    pathname,
    mode,
    dashboardData,
    initialFlags,
    availability,
    cookieStore,
    initiallyLocked,
    privacyEnabled,
    lockedUntil,
    useEssentialShell,
    framePlaceholder: false,
    children,
  });
}
