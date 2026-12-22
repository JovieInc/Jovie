import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const {
  cookiesMock,
  dashboardShellContentMock,
  getAppFlagValueMock,
  getCachedAuthMock,
  getCurrentAdminPageAccessMock,
  getSessionUserSeedMock,
  headersMock,
  redirectMock,
  suspendShellContentMock,
  unstableRethrowMock,
} = vi.hoisted(() => ({
  cookiesMock: vi.fn(),
  dashboardShellContentMock: vi.fn(),
  getAppFlagValueMock: vi.fn(),
  getCachedAuthMock: vi.fn(),
  getCurrentAdminPageAccessMock: vi.fn(),
  getSessionUserSeedMock: vi.fn(),
  headersMock: vi.fn(),
  redirectMock: vi.fn((href: string) => {
    throw new Error(`NEXT_REDIRECT:${href}`);
  }),
  suspendShellContentMock: { value: false },
  unstableRethrowMock: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));

vi.mock('next/headers', () => ({ headers: headersMock, cookies: cookiesMock }));
vi.mock('next/navigation', () => ({
  redirect: redirectMock,
  unstable_rethrow: (error: unknown) => {
    unstableRethrowMock(error);
    if (error instanceof Error && error.message.startsWith('NEXT_REDIRECT:')) {
      throw error;
    }
  },
}));

vi.mock('@/components/features/admin/OvieRouteUsageBeacon', () => ({
  OvieRouteUsageBeacon: () => null,
}));
vi.mock('@/components/organisms/AppShellSkeleton', () => ({
  AppShellSkeleton: ({
    main,
    sidebarCollapsed,
  }: {
    readonly main?: ReactNode;
    readonly sidebarCollapsed?: boolean;
  }) => (
    <div
      data-testid='app-shell-skeleton'
      data-sidebar-collapsed={String(Boolean(sidebarCollapsed))}
    >
      {main}
    </div>
  ),
}));
vi.mock('@/components/organisms/PersistentAudioBar', () => ({
  PersistentAudioBar: () => null,
}));
vi.mock('@/components/providers/NuqsProvider', () => ({
  NuqsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/shell/LyricsRouteSkeleton', () => ({
  LyricsRouteSkeleton: () => null,
}));
vi.mock('@/components/shell/TasksRouteSkeleton', () => ({
  TasksRouteSkeleton: () => <div data-testid='tasks-route-skeleton' />,
}));
const errorBannerMock = vi.hoisted(() => vi.fn((_props: unknown) => null));

vi.mock('@/features/feedback/ErrorBanner', () => ({
  ErrorBanner: errorBannerMock,
}));

vi.mock('@/lib/admin/page-access', () => ({
  getCurrentAdminPageAccess: getCurrentAdminPageAccessMock,
}));
vi.mock('@/lib/auth/access-route-redirect', () => ({
  canAccessAppShell: () => true,
}));
vi.mock('@/lib/auth/build-app-shell-signin-url', () => ({
  buildAppShellSignInUrl: () => APP_ROUTES.SIGNIN,
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: getCachedAuthMock,
  getSessionUserSeed: getSessionUserSeedMock,
}));
vi.mock('@/lib/auth/client', () => ({
  authClient: { useSession: () => ({ data: null, isPending: true }) },
}));
vi.mock('@/lib/auth/gate', () => ({
  resolveUserState: vi.fn(() => ({ state: 'active' })),
}));
vi.mock('@/lib/flags/server', () => ({
  getAppFlagValue: getAppFlagValueMock,
}));

vi.mock('./chat/ChatLoadingState', () => ({
  default: () => <div data-testid='chat-route-skeleton' />,
}));
vi.mock('./releases/loading', () => ({
  ReleaseTableSkeleton: () => null,
}));
vi.mock('./library/LibraryLoadingState', () => ({
  LibraryLoadingState: () => null,
}));
vi.mock('./calendar/CalendarRouteSkeleton', () => ({
  CalendarRouteSkeleton: () => null,
}));
vi.mock('./links/LinksRouteSkeleton', () => ({
  LinksRouteSkeleton: () => null,
}));
vi.mock('./profiles/ProfilesRouteSkeleton', () => ({
  ProfilesRouteSkeleton: () => null,
}));
vi.mock('./settings/SettingsRouteSkeleton', () => ({
  SettingsRouteSkeleton: () => <div data-testid='settings-route-skeleton' />,
}));
vi.mock('./tour-dates/TourDatesRouteSkeleton', () => ({
  TourDatesRouteSkeleton: () => null,
}));
vi.mock('./DashboardShellContent', () => ({
  DashboardShellContent: (props: {
    readonly children: ReactNode;
    readonly mode: string;
  }) => {
    dashboardShellContentMock(props);
    if (suspendShellContentMock.value) {
      throw new Promise(() => {});
    }
    return <div data-shell-mode={props.mode}>{props.children}</div>;
  },
}));

import { JovieAuthValuesProvider, useUserSafe } from '@/hooks/useJovieAuth';
import AppShellLayout from './layout';

function AccountProbe() {
  const { isLoaded, user } = useUserSafe();
  return (
    <div data-testid='account-probe'>
      {isLoaded ? (user?.fullName ?? 'signed out') : 'loading'}
    </div>
  );
}

describe('AppShellLayout OV mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCachedAuthMock.mockResolvedValue({ userId: 'user_test' });
    getSessionUserSeedMock.mockResolvedValue(null);
    cookiesMock.mockResolvedValue({ get: () => undefined });
    getAppFlagValueMock.mockResolvedValue(true);
    suspendShellContentMock.value = false;
    unstableRethrowMock.mockReset();
  });

  it('terminates unauthorized OV requests before shell or flag data loads', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'ov' })
    );
    getCurrentAdminPageAccessMock.mockResolvedValue({
      userId: 'user_test',
      isAuthenticated: true,
      hasAdminRole: false,
    });

    await expect(
      AppShellLayout({ children: <div>private admin data</div> })
    ).rejects.toThrow(`NEXT_REDIRECT:${APP_ROUTES.DASHBOARD}`);

    expect(dashboardShellContentMock).not.toHaveBeenCalled();
    expect(getAppFlagValueMock).not.toHaveBeenCalled();
  });

  it('propagates authorized OV mode into the first server render', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'ov' })
    );
    getCurrentAdminPageAccessMock.mockResolvedValue({
      userId: 'user_test',
      isAuthenticated: true,
      hasAdminRole: true,
    });

    render(await AppShellLayout({ children: <div>OV content</div> }));

    expect(
      screen.getByText('OV content').closest('[data-shell-mode]')
    ).toHaveAttribute('data-shell-mode', 'ov');
  });

  it('does not consult the admin gate for customer routes', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'customer' })
    );

    render(await AppShellLayout({ children: <div>Customer content</div> }));

    expect(getCurrentAdminPageAccessMock).not.toHaveBeenCalled();
    expect(
      screen.getByText('Customer content').closest('[data-shell-mode]')
    ).toHaveAttribute('data-shell-mode', 'customer');
  });

  it('keeps the first authenticated shell boot on the stable shell fallback while content streams', async () => {
    headersMock.mockResolvedValue(
      new Headers({
        'next-url': APP_ROUTES.TASKS,
        'x-jovie-app-shell-mode': 'customer',
      })
    );
    suspendShellContentMock.value = true;

    render(await AppShellLayout({ children: <div>Tasks content</div> }));

    expect(screen.getByTestId('app-shell-skeleton')).toContainElement(
      screen.getByTestId('tasks-route-skeleton')
    );

    headersMock.mockResolvedValue(
      new Headers({
        'next-url': APP_ROUTES.LIBRARY,
        'x-jovie-app-shell-mode': 'customer',
      })
    );

    render(await AppShellLayout({ children: <div>Library content</div> }));

    expect(screen.getAllByTestId('app-shell-skeleton')).toHaveLength(2);
  });

  it('boots settings into its own route-shaped skeleton', async () => {
    headersMock.mockResolvedValue(
      new Headers({
        'next-url': APP_ROUTES.SETTINGS_ACCOUNT,
        'x-jovie-app-shell-mode': 'customer',
      })
    );
    suspendShellContentMock.value = true;

    render(await AppShellLayout({ children: <div>Settings content</div> }));

    expect(screen.getByTestId('app-shell-skeleton')).toContainElement(
      screen.getByTestId('settings-route-skeleton')
    );
  });

  it('keeps unknown loading routes neutral instead of flashing chat', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'customer' })
    );
    suspendShellContentMock.value = true;

    render(await AppShellLayout({ children: <div>Unknown content</div> }));

    expect(screen.getByTestId('app-shell-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-route-skeleton')).toBeNull();
  });

  it('keeps the fatal recovery action primary and the return path secondary', async () => {
    const failure = new Error('workspace query failed');
    getCachedAuthMock.mockRejectedValueOnce(failure);

    render(await AppShellLayout({ children: <div>Unavailable content</div> }));

    expect(unstableRethrowMock).toHaveBeenCalledWith(failure);
    expect(errorBannerMock.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        title: 'Dashboard failed to load',
        actions: [
          expect.objectContaining({ label: 'Try again', variant: 'primary' }),
          expect.objectContaining({
            label: 'Return to Jovie',
            variant: 'secondary',
          }),
        ],
      })
    );
  });

  it.each([
    ['false', 'true'],
    ['true', 'false'],
    [undefined, 'false'],
  ])(
    'draws the persisted sidebar state (cookie %s) in the shell fallback, like app/app/loading.tsx',
    async (cookie, collapsed) => {
      headersMock.mockResolvedValue(
        new Headers({
          'next-url': APP_ROUTES.TASKS,
          'x-jovie-app-shell-mode': 'customer',
        })
      );
      cookiesMock.mockResolvedValue({
        get: (name: string) =>
          name === 'sidebar:state' && cookie !== undefined
            ? { value: cookie }
            : undefined,
      });
      suspendShellContentMock.value = true;

      render(await AppShellLayout({ children: <div>Tasks content</div> }));

      expect(screen.getByTestId('app-shell-skeleton')).toHaveAttribute(
        'data-sidebar-collapsed',
        collapsed
      );
    }
  );

  it('gives account chrome the verified user before the browser session request settles', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'customer' })
    );
    getSessionUserSeedMock.mockResolvedValue({
      id: 'ba_user_tim',
      email: 'tim@jov.ie',
      name: 'Tim White',
    });

    render(
      <JovieAuthValuesProvider>
        {await AppShellLayout({ children: <AccountProbe /> })}
      </JovieAuthValuesProvider>
    );

    expect(screen.getByTestId('account-probe')).toHaveTextContent('Tim White');
  });
});
