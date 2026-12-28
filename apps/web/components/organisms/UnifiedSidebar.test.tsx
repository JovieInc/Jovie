import { fireEvent, screen, waitFor } from '@testing-library/react';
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

  it('uses the app rail and header without creator cards in the demo catalog', () => {
    electronRuntimeMock.isElectronRuntime = false;
    const { container } = renderUnifiedSidebar({
      pathname: '/demo/showcase/released-catalog',
      section: 'dashboard',
      data: {
        claimStage: 'proof_needed',
        profileCompletion: {
          percentage: 50,
          completedCount: 2,
          totalCount: 4,
          profileIsLive: false,
          steps: [],
        },
      },
    });

    expect(dashboardNavPropsMock.mock.calls.at(-1)?.[0]).toMatchObject({
      penRail: true,
      headerOwnsInbox: true,
    });
    expect(
      container.querySelector('[data-sidebar-header-actions="true"]')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('claim-status-link')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('sidebar-profile-completion')
    ).not.toBeInTheDocument();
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
    async (claimStage, section, shown) => {
      // The card is lazy; load its module first so the wait is only a render.
      await import('@/features/dashboard/molecules/ClaimStatusLink');
      renderUnifiedSidebar({ section, data: { claimStage } });
      if (shown)
        expect(
          await screen.findByTestId('claim-status-link')
        ).toHaveTextContent('Your page goes public');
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

describe('UnifiedSidebar one Home and one footer button (JOV-16959)', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it.each(['dashboard', 'ov'] as const)(
    'adds no second Home entry to the Electron %s sidebar',
    section => {
      electronRuntimeMock.isElectronRuntime = true;
      renderUnifiedSidebar({
        pathname:
          section === 'ov' ? APP_ROUTES.ADMIN_CHAT : APP_ROUTES.DASHBOARD,
        section,
      });
      expect(
        document.querySelector('[data-sidebar-header-actions="true"]')
      ).toBeNull();
      expect(screen.queryAllByRole('link', { name: /Home/ })).toHaveLength(0);
    }
  );

  it.each(['dashboard', 'ov'] as const)(
    'shows the brand mark in the one %s footer button',
    section => {
      renderUnifiedSidebar({
        pathname:
          section === 'ov' ? APP_ROUTES.ADMIN_CHAT : APP_ROUTES.DASHBOARD,
        section,
      });
      const footer = screen.getByTestId('sidebar-o-presence');
      expect(footer.querySelectorAll('a')).toHaveLength(0);
      const account = screen.getByTestId('user-button');
      expect(account.querySelector('[data-brand-variant]')).not.toBeNull();
    }
  );
});

describe('UnifiedSidebar one search row (JOV-16959)', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it.each([
    ['dashboard', APP_ROUTES.DASHBOARD],
    ['ov', APP_ROUTES.ADMIN_CHAT],
  ] as const)(
    'puts global search first in the %s sidebar',
    (section, pathname) => {
      electronRuntimeMock.isElectronRuntime = false;
      renderUnifiedSidebar({ pathname, section });
      const row = document.querySelector('[data-sidebar-search-row]');
      expect(row).toHaveAttribute('data-sidebar-search-row', 'global');
      const content = document.querySelector('[data-sidebar="group-content"]');
      expect(content?.firstElementChild).toBe(row);
    }
  );

  it('keeps Settings on its own navigation with no sidebar search row', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.SETTINGS,
      section: 'settings',
    });
    const back = screen.getByRole('link', { name: 'Back to App' });
    expect(back.closest('[data-sidebar-brand-row]')).toBeNull();
    expect(back).toHaveAttribute('href', APP_ROUTES.DASHBOARD);
    expect(document.querySelector('[data-sidebar-search-row]')).toBeNull();
  });
});

describe('UnifiedSidebar contextual index', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('puts the page list beside the global icon column under one search row', async () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      contextualContent: <button type='button'>First Frost pitch</button>,
    });

    const index = await waitFor(() => {
      const node = document.querySelector('[data-sidebar-contextual-index]');
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(screen.getByRole('searchbox', { name: 'Filter items' })).toBe(
      index.querySelector('input')
    );
    const rail = index.querySelector('[data-sidebar-contextual-rail]');
    expect(rail).toHaveAttribute('data-sidebar-contextual-rail', 'true');
    expect(rail).not.toHaveAttribute('data-collapsible');
    expect(rail?.querySelector('[data-testid="dashboard-nav"]')).not.toBeNull();
    expect(
      index.querySelector('[data-sidebar-contextual-list]')
    ).toHaveTextContent('First Frost pitch');
  });

  it('keeps the contextual list in place during the exit', async () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      contextualContent: <button type='button'>Review pitch</button>,
    });
    const pitch = await screen.findByText('Review pitch');
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(pitch.closest('[data-rail-phase]')).toHaveAttribute(
      'data-rail-phase',
      'closing'
    );
    await waitFor(() => expect(pitch).not.toBeInTheDocument());
  });

  it('unmounts the contextual column when the sidebar is closed', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      sidebarDefaultOpen: false,
      contextualContent: <button type='button'>First Frost pitch</button>,
    });

    expect(
      document.querySelector('[data-sidebar-contextual-index]')
    ).toBeNull();
    expect(screen.queryByText('First Frost pitch')).toBeNull();
    expect(screen.getByTestId('dashboard-nav')).toBeInTheDocument();
  });

  it('keeps the ordinary sidebar without a contextual index', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    expect(
      document.querySelector('[data-sidebar-contextual-index]')
    ).toBeNull();
    expect(screen.getByTestId('dashboard-nav')).toBeInTheDocument();
  });
});
