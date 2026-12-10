import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { APP_ROUTES } from '@/constants/routes';
import {
  electronRuntimeMock,
  nowPlayingBridgePropsMock,
  renderUnifiedSidebar,
  resetUnifiedSidebarTestState,
} from './UnifiedSidebar.test-harness';
import { dashboardData } from './unified-sidebar-dashboard-data';

vi.mock('next/link', async () =>
  (await import('./UnifiedSidebar.mock-factories')).nextLinkMock()
);

vi.mock('next/navigation', async () =>
  (await import('./UnifiedSidebar.mock-factories')).nextNavigationMock()
);

vi.mock('@/lib/desktop/electron-bridge', async importOriginal =>
  (await import('./UnifiedSidebar.mock-factories')).electronBridgeMock(
    await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()
  )
);

vi.mock('@/hooks/useClerkSafe', async () =>
  (await import('./UnifiedSidebar.mock-factories')).clerkSafeMock()
);

vi.mock('@/features/dashboard/dashboard-nav', async () =>
  (await import('./UnifiedSidebar.mock-factories')).dashboardNavMock()
);

vi.mock('@/components/shell/HeaderSearchSurfaceFromContext', async () =>
  (await import('./UnifiedSidebar.mock-factories')).headerSearchSurfaceMock()
);

vi.mock('@/components/organisms/user-button', async () =>
  (await import('./UnifiedSidebar.mock-factories')).userButtonMock()
);

vi.mock('@/components/organisms/SidebarDockBridge', async () =>
  (await import('./UnifiedSidebar.mock-factories')).sidebarDockBridgeMock()
);

describe('UnifiedSidebar identity and dock', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('keeps the identity switcher out of the sidebar header', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      data: {
        creatorProfiles: [
          dashboardData.creatorProfiles[0],
          {
            id: 'profile_456',
            avatarUrl: null,
            displayName: 'Second Act',
            username: 'secondact',
            usernameNormalized: 'secondact',
          } as DashboardData['creatorProfiles'][number],
        ],
      },
    });

    const header = document.querySelector('[data-sidebar="header"]');
    expect(
      within(header as HTMLElement).queryByRole('button', {
        name: /Switch identity:/,
      })
    ).not.toBeInTheDocument();
  });

  it('hides the identity switcher for a single-identity account', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    expect(
      screen.queryByRole('button', { name: /Switch identity:/ })
    ).not.toBeInTheDocument();
  });

  it("orders update, What's New, and now-playing in the ambient dock", () => {
    electronRuntimeMock.isElectronRuntime = false;
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    const dock = container.querySelector('[data-sidebar-dock="true"]');
    const update = screen.getByTestId('update-available-pill');
    const whatsNew = screen.getByTestId('sidebar-whats-new');
    const nowPlaying = screen.getByTestId('sidebar-now-playing-bridge');
    expect(dock).toContainElement(update);
    expect(dock).toContainElement(whatsNew);
    expect(dock).toContainElement(nowPlaying);
    expect(update.compareDocumentPosition(whatsNew)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(whatsNew.compareDocumentPosition(nowPlaying)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('tells the dock whether the viewer already claimed a handle', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });
    expect(nowPlayingBridgePropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ userState: { hasClaimedHandle: true } })
    );
  });

  it("keeps one account control and the shared What's New card in the Settings footer", async () => {
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.SETTINGS,
      section: 'settings',
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(screen.queryByTestId('sidebar-user-panel')).not.toBeInTheDocument();
    expect(container.querySelector('[data-sidebar-dock]')).toContainElement(
      screen.getByTestId('sidebar-whats-new')
    );
    expect(screen.getByTestId('sidebar-o-presence')).toContainElement(
      screen.getByTestId('user-button')
    );
    expect(screen.getAllByTestId('user-button')).toHaveLength(1);
    const backLinks = screen.getAllByRole('link', { name: 'Back to App' });
    expect(
      backLinks.some(link => link.getAttribute('href') === APP_ROUTES.DASHBOARD)
    ).toBe(true);
    expect(
      within(
        screen.getByRole('navigation', { name: 'settings navigation' })
      ).getByRole('searchbox', { name: 'Search Settings' })
    ).toBeVisible();
  });

  it('keeps the unified user panel when a route-owned sidebar override replaces nav', () => {
    renderUnifiedSidebar({
      overrideContent: <span>Library-owned sidebar</span>,
      section: 'library',
    });

    expect(screen.getByText('Library-owned sidebar')).toBeInTheDocument();
    const footer = document.querySelector('[data-sidebar="footer"]');
    expect(footer).not.toBeNull();
    expect(
      within(footer as HTMLElement).getByTestId('user-button')
    ).toBeInTheDocument();
  });
});

// JOV-8137: the completion widget persists in the sidebar on every page
// until the profile hits 100%.
describe('UnifiedSidebar profile completion widget (JOV-8137)', () => {
  const incompleteCompletion = {
    percentage: 50,
    completedCount: 2,
    totalCount: 4,
    steps: [
      {
        id: 'avatar' as const,
        label: 'Add A Profile Photo',
        description: 'A recognizable photo makes your page feel personal.',
        href: APP_ROUTES.SETTINGS_PROFILE,
      },
    ],
    profileIsLive: false,
  };

  it('renders the completion widget while the profile is incomplete', () => {
    renderUnifiedSidebar({
      section: 'dashboard',
      data: { profileCompletion: incompleteCompletion },
    });

    expect(
      screen.getByTestId('sidebar-profile-completion')
    ).toBeInTheDocument();
  });

  it('renders no completion widget once the profile is complete', () => {
    renderUnifiedSidebar({
      section: 'dashboard',
      data: {
        profileCompletion: {
          ...incompleteCompletion,
          percentage: 100,
          completedCount: 4,
          steps: [],
          profileIsLive: true,
        },
      },
    });

    expect(
      document.querySelector('[data-testid="sidebar-profile-completion"]')
    ).toBeNull();
  });
});
