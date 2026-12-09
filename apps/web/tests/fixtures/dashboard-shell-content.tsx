import { useState } from 'react';
import { vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { APP_ROUTES } from '@/constants/routes';

const mocks = vi.hoisted(() => ({
  getFreshAuth: vi.fn(),
  privacyState: vi.fn(),
  dashboard: vi.fn(),
  shellDashboard: vi.fn(),
  flags: vi.fn(),
  dehydrated: vi.fn(),
  essential: vi.fn(),
  captureError: vi.fn(),
  banStatus: vi.fn(),
  banned: false,
  boundaryMounts: 0,
  replace: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => '/app',
}));
vi.mock('@/components/UnavailablePage', () => ({
  UnavailablePage: () => (
    <main>
      <h1>Unavailable</h1>
    </main>
  ),
}));
vi.mock('@/components/organisms/AuthShellWrapper', () => ({
  AuthShellWrapper: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@/components/organisms/OperatorBannerWrapper', () => ({
  OperatorBannerWrapper: () => null,
}));
vi.mock('@/features/admin/OperatorBannerWrapper', () => ({
  OperatorBannerWrapper: () => null,
}));
vi.mock('@/features/admin/ImpersonationBannerWrapper', () => ({
  ImpersonationBannerWrapper: () => null,
}));
vi.mock('@/lib/app-shell/WorkspaceLockScreenLazy', () => ({
  WorkspaceLockScreenLazy: () => <div>Unlock Ovie</div>,
}));
vi.mock('@/lib/auth/ban-check', () => ({
  getUserBanStatus: mocks.banStatus,
}));
vi.mock('@/lib/auth/cached', () => ({ getFreshAuth: mocks.getFreshAuth }));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.captureError }));
vi.mock('@/lib/ovie/privacy-lock/server', () => ({
  getOviePrivacyLockState: mocks.privacyState,
}));
vi.mock('@/lib/app-shell/workspaces', () => ({
  shouldRenderOperatorChrome: () => true,
}));
vi.mock('@/lib/flags/client', () => ({
  AppFlagProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@/lib/flags/route-snapshots', () => ({
  resolveAppShellRouteFlagNames: () => [],
}));
vi.mock('@/lib/flags/server', () => ({
  getAppFlagsSnapshot: mocks.flags,
}));
vi.mock('@/lib/queries', () => ({
  HydrateClient: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@/lib/queries/server', () => ({
  getDehydratedState: mocks.dehydrated,
}));
vi.mock('@/lib/workspace-lock/money-visibility', () => ({
  MoneyVisibilityProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@/lib/workspace-lock/workspace-lock', () => ({
  isMoneyHiddenCookieValue: () => false,
  MONEY_HIDDEN_COOKIE: 'money',
}));
vi.mock('@/app/app/(shell)/DashboardLoadTracker', () => ({
  DashboardLoadTracker: () => null,
}));
vi.mock('@/app/app/(shell)/DashboardShellPrivacyBoundary', () => ({
  DashboardShellPrivacyBoundary: ({
    children,
    initiallyLocked,
    dashboardData,
    unlockedShellChrome,
  }: {
    children: React.ReactNode;
    initiallyLocked: boolean;
    dashboardData: DashboardData | null;
    unlockedShellChrome?: React.ReactNode;
  }) => {
    const [locked] = useState(initiallyLocked);
    const [mountId] = useState(() => ++mocks.boundaryMounts);
    if (!dashboardData && !locked) return null;
    return (
      <div
        data-boundary-mount={mountId}
        data-has-chrome={String(Boolean(unlockedShellChrome))}
        data-has-children={String(Boolean(children))}
        data-initially-locked={String(initiallyLocked)}
        data-effective-locked={String(locked)}
      >
        {locked ? (
          <div>Unlock Ovie</div>
        ) : (
          dashboardData && (
            <DashboardDataProvider value={dashboardData}>
              {unlockedShellChrome}
              {children}
            </DashboardDataProvider>
          )
        )}
      </div>
    );
  },
}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  setSidebarCollapsed: vi.fn(),
}));
vi.mock('@/app/app/(shell)/dashboard/actions/dashboard-data', () => ({
  getDashboardData: mocks.dashboard,
  getDashboardShellData: mocks.shellDashboard,
}));
vi.mock('@/app/app/(shell)/shell-route-matches', () => ({
  shouldRedirectToOnboarding: () => false,
  shouldUseEssentialShellData: mocks.essential,
  shouldDefaultOpenShellPreview: (
    pathname: string | null,
    useEssentialShell: boolean
  ) =>
    !useEssentialShell ||
    pathname === APP_ROUTES.SETTINGS_PROFILE ||
    Boolean(pathname?.startsWith(`${APP_ROUTES.SETTINGS_PROFILE}/`)),
}));

export { mocks };

export const ovieState = (enabled: boolean, locked: boolean) => {
  mocks.getFreshAuth.mockResolvedValue({
    userId: 'user-1',
    sessionId: 'session-1',
  });
  mocks.privacyState.mockResolvedValue({
    enabled,
    locked,
    unlockedUntil: null,
  });
};

export function resetDashboardShellMocks(
  dashboardData: typeof import('@/app/app/(shell)/DashboardShellContent.test-helpers').dashboardData
) {
  mocks.boundaryMounts = 0;
  mocks.banned = false;
  mocks.banStatus
    .mockReset()
    .mockImplementation(async () => ({ isBanned: mocks.banned }));
  mocks.shellDashboard.mockReset().mockResolvedValue(dashboardData);
  mocks.dashboard.mockReset().mockResolvedValue(dashboardData);
  mocks.flags.mockResolvedValue({});
  mocks.dehydrated.mockReturnValue({ private: 'cache' });
  mocks.essential.mockReturnValue(true);
}
