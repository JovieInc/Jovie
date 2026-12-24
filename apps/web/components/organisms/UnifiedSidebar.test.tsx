import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  dashboardNavPropsMock,
  electronRuntimeMock,
  renderUnifiedSidebar,
  resetUnifiedSidebarTestState,
} from '@/tests/unit/components/organisms/UnifiedSidebar.test-harness';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('next/link', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).nextLinkMock()
);

vi.mock('next/navigation', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).nextNavigationMock()
);

vi.mock('@/lib/desktop/electron-bridge', async importOriginal =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).electronBridgeMock(
    await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()
  )
);

vi.mock('@/hooks/useClerkSafe', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).clerkSafeMock()
);

vi.mock('@/features/dashboard/dashboard-nav', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).dashboardNavMock()
);

vi.mock('@/components/shell/HeaderSearchSurfaceFromContext', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).headerSearchSurfaceMock()
);

vi.mock('@/components/organisms/user-button', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).userButtonMock()
);

vi.mock('@/components/organisms/SidebarDockBridge', async () =>
  (
    await import(
      '@/tests/unit/components/organisms/UnifiedSidebar.mock-factories'
    )
  ).sidebarDockBridgeMock()
);

describe('UnifiedSidebar certificate states', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('renders the persistent rail with the brand row and header actions', () => {
    renderUnifiedSidebar({ section: 'dashboard' });
    expect(
      document.querySelector('[data-sidebar-brand-row]')
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-shell-rail-motion="left"]')
    ).toBeInTheDocument();
  });

  it('shows the completion card while profile setup is partial', () => {
    renderUnifiedSidebar({
      section: 'dashboard',
      data: {
        profileCompletion: {
          percentage: 50,
          completedCount: 2,
          totalCount: 4,
          profileIsLive: false,
          steps: [],
        },
      },
    });
    expect(
      screen.getByTestId('sidebar-profile-completion')
    ).toBeInTheDocument();
  });

  it.each([
    ['proof_needed', 'dashboard', true],
    ['approved', 'dashboard', false],
    ['proof_needed', 'admin', false],
  ] as const)(
    'claim %s in %s shows the claim link: %s',
    (claimStage, section, shown) => {
      renderUnifiedSidebar({ section, data: { claimStage } });
      expect(screen.queryAllByTestId('claim-status-link')).toHaveLength(
        shown ? 1 : 0
      );
    }
  );

  it('has no axe violations in the shell rail', async () => {
    const { container } = renderUnifiedSidebar({ section: 'dashboard' });
    await expectNoA11yViolations(container);
  });

  // #28569 dropped the operator guard, so the brand row and the nav could both
  // give up the Home bell on /app/admin: the nav suppressed its search-slot bell
  // while the brand row rendered no inbox link. One owner per section, asserted
  // as a table so a future derivation change fails here, not in Storybook.
  it('gives the Home bell exactly one owner on every shell section', () => {
    electronRuntimeMock.isElectronRuntime = false;

    const sections = [
      {
        pathname: APP_ROUTES.LEGACY_ADMIN,
        section: 'admin' as const,
        penRail: false,
        headerOwnsInbox: false,
      },
      {
        pathname: APP_ROUTES.DASHBOARD,
        section: 'dashboard' as const,
        penRail: true,
        headerOwnsInbox: true,
      },
      {
        pathname: APP_ROUTES.ADMIN_CHAT,
        section: 'ov' as const,
        penRail: true,
        headerOwnsInbox: true,
      },
    ];

    for (const expected of sections) {
      const { unmount } = renderUnifiedSidebar({
        pathname: expected.pathname,
        section: expected.section,
      });

      expect(dashboardNavPropsMock.mock.calls.at(-1)?.[0]).toMatchObject({
        headerOwnsInbox: expected.headerOwnsInbox,
        penRail: expected.penRail,
      });
      expect(
        document.querySelectorAll('[data-sidebar-header-actions="true"]')
          .length > 0
      ).toBe(expected.headerOwnsInbox);

      unmount();
    }
  });
});
