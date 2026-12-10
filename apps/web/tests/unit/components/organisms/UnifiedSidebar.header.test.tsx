import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  dashboardNavPropsMock,
  electronRuntimeMock,
  renderUnifiedSidebar,
  resetUnifiedSidebarTestState,
} from './UnifiedSidebar.test-harness';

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

describe('UnifiedSidebar header', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('renders the brand row for Ovie shell chrome', () => {
    renderUnifiedSidebar({ section: 'ov', variant: 'ov' });
    expect(
      document.querySelector('[data-sidebar-brand-row]')
    ).toBeInTheDocument();
  });

  it('uses existing subtle border token without growing --linear-* namespace', () => {
    const linearTokens = readFileSync(
      join(__dirname, '../../../..', 'styles/linear-tokens.css'),
      'utf8'
    );
    const designSystem = readFileSync(
      join(__dirname, '../../../..', 'styles/design-system.css'),
      'utf8'
    );

    expect(linearTokens).toMatch(
      /--linear-border-subtle:\s*rgba\(0, 0, 0, 0\.06\);/
    );
    // --app-shell-frame-seam was retired from linear-tokens.css to
    // design-system.css (JOV-5466); assert canonical location.
    expect(designSystem).toMatch(
      /--app-shell-frame-seam:\s*rgba\(0, 0, 0, 0\.045\);/
    );
    expect(linearTokens).toMatch(
      /:root\.dark[\s\S]*--linear-border-subtle:\s*rgba\(168, 176, 195, 0\.1\);/
    );
    expect(designSystem).toMatch(
      /:root\.dark[\s\S]*--app-shell-frame-seam:\s*rgba\(168, 176, 195, 0\.1\);/
    );
    expect(linearTokens).not.toMatch(/--linear-border-divider-subtle/);
    // The retired token must not reappear in the linear namespace.
    expect(linearTokens).not.toMatch(/--linear-app-frame-seam/);
  });

  it('uses the single unified header-height token for route/operator sidebar headers (founder lock 2026-09-25)', () => {
    const source = readFileSync(
      join(__dirname, '../../../..', 'components/organisms/UnifiedSidebar.tsx'),
      'utf8'
    );

    expect(source).toContain("'h-(--app-shell-header-height) shrink-0 py-0.5'");
    expect(source).not.toContain(
      "'h-(--app-shell-header-height-compact) py-0.5'"
    );
  });

  it('omits header New Conversation and the web collapse control in Electron dashboard mode', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    expect(
      screen.queryByRole('button', { name: 'Ask Jovie' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tim White account' })
    ).toBeEnabled();
    expect(
      screen.queryByRole('link', { name: 'New Chat' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Collapse sidebar' })
    ).not.toBeInTheDocument();
  });

  it('keeps the Settings navigation separate from the shared editorial dock', () => {
    electronRuntimeMock.isElectronRuntime = false;
    renderUnifiedSidebar({
      pathname: APP_ROUTES.SETTINGS,
      section: 'settings',
    });

    const dock = screen
      .getByTestId('sidebar-whats-new')
      .closest('[data-sidebar-dock]');
    expect(dock).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: 'Back to App' })) {
      expect(dock).not.toContainElement(link);
    }
  });

  it('keeps the operator inbox and its badge out of the customer sidebar', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    expect(
      screen.queryByRole('navigation', { name: 'OV Navigation' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^\d+ open cases?$/)).not.toBeInTheDocument();
  });

  it('uses the in-sidebar collapse control as the web dashboard toggle', () => {
    electronRuntimeMock.isElectronRuntime = false;

    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    expect(
      screen.getByRole('button', { name: 'Collapse sidebar' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'New Chat' })
    ).not.toBeInTheDocument();
  });

  it('keeps admin setup and primary navigation together outside the footer on Work', () => {
    electronRuntimeMock.isElectronRuntime = false;
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.LIBRARY,
      section: 'library',
      isAdmin: true,
      data: {
        profileCompletion: {
          percentage: 75,
          completedCount: 3,
          totalCount: 4,
          profileIsLive: false,
          steps: [
            {
              id: 'music-links',
              label: 'Add Your Music Platforms',
              description:
                'Help listeners stream your music on major platforms',
              href: APP_ROUTES.CHAT_PROFILE_PANEL,
            },
          ],
        },
      },
    });

    const setup = screen.getByRole('link', {
      name: /Add Your Music Platforms/,
    });
    const content = container.querySelector('[data-sidebar="content"]');
    expect(content).toContainElement(screen.getByTestId('dashboard-nav'));
    expect(content).toContainElement(setup);
    expect(setup).toHaveAttribute('href', APP_ROUTES.CHAT_PROFILE_PANEL);
    expect(
      container.querySelector('[data-sidebar="footer"]')
    ).not.toContainElement(setup);
    expect(
      screen.queryByRole('button', {
        name: 'Dismiss Profile Completion Card',
      })
    ).not.toBeInTheDocument();
  });

  it('stages browser header chrome without dropping the expanded toggle (JOV-4522)', () => {
    electronRuntimeMock.isElectronRuntime = false;

    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    // The wrapper stages the in-sidebar control out when the main header
    // takes ownership in compact mode; the expanded control stays mounted.
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(toggle.parentElement?.className).toContain(
      'group-data-[collapsible=icon]:order-first'
    );
    expect(toggle.parentElement?.className).toContain(
      'group-data-[collapsible=icon]:mx-auto'
    );

    const brandRow = toggle.closest('[data-sidebar-brand-row]');
    expect(brandRow).not.toBeNull();
    const stagedCluster = brandRow?.querySelector(
      '[data-sidebar-header-actions]'
    );
    expect(stagedCluster).not.toBeNull();
    expect(stagedCluster?.className).toContain(
      'group-data-[collapsible=icon]:max-w-0'
    );
    expect(stagedCluster?.className).not.toContain(
      'group-data-[collapsible=icon]:hidden'
    );
  });

  it('renders bell and rail toggle from one header actions contract in the brand row', () => {
    electronRuntimeMock.isElectronRuntime = false;

    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    const brandRow = toggle.closest('[data-sidebar-brand-row]');
    const toggleSlot = toggle.closest('[data-sidebar-header-toggle-slot]');
    expect(toggleSlot).not.toBeNull();
    expect(brandRow?.contains(toggleSlot ?? null)).toBe(true);

    const bell = screen.getByRole('link', { name: /^Home/ });
    expect(bell.closest('[data-sidebar-header-actions]')?.contains(bell)).toBe(
      true
    );
    // Bell and toggle share the same 28px box so the header reads as one row.
    for (const control of [bell, toggle]) {
      expect(control).toHaveClass('size-7', 'rounded-md', 'focus-ring-themed');
    }
  });

  it.each([
    {
      section: 'dashboard' as const,
      variant: 'jovie' as const,
      pathname: APP_ROUTES.DASHBOARD,
    },
    { section: 'ov' as const, variant: 'ov' as const, pathname: APP_ROUTES.OV },
  ])(
    'keeps the canonical $variant logo exposed when restored collapsed',
    ({ section, variant, pathname }) => {
      electronRuntimeMock.isElectronRuntime = false;
      const { container } = renderUnifiedSidebar({
        section,
        variant,
        pathname,
        isAdmin: true,
        sidebarDefaultOpen: false,
      });
      const logos = container.querySelectorAll(
        `[data-sidebar-o-presence] [data-brand-variant="${variant}"]`
      );
      expect(logos).toHaveLength(1);
      expect(
        logos[0].parentElement?.closest('[inert], [aria-hidden="true"]')
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: /Switch Workspace:/ })
      ).not.toBeInTheDocument();
      expect(
        screen.getAllByRole('button', { name: 'Expand sidebar' })
      ).toHaveLength(1);
    }
  );

  it('keeps workspace wordmarks out of the header for admins', () => {
    electronRuntimeMock.isElectronRuntime = false;
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      isAdmin: true,
    });

    expect(
      screen.queryByRole('button', { name: /Switch Workspace:/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Jovie')).not.toBeInTheDocument();
  });

  it('does not expose a header workspace switcher to non-admins', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
      isAdmin: false,
    });

    expect(
      screen.queryByRole('button', { name: /Switch Workspace:/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ask Jovie' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tim White account' })
    ).toBeEnabled();
  });

  it('keeps the OV wordmark out of the header for admins', () => {
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.OV,
      section: 'ov',
      isAdmin: true,
      variant: 'ov',
    });

    expect(
      screen.queryByRole('button', { name: /Switch Workspace:/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('OV')).not.toBeInTheDocument();
    expect(
      container.querySelector(
        '[data-sidebar-o-presence] [data-brand-variant="ov"]'
      )
    ).not.toBeNull();
  });

  it('draws the OV O once, in the footer, with no header glyph', () => {
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.OV,
      section: 'ov',
      variant: 'ov',
    });

    expect(
      container.querySelectorAll('[data-sidebar="header"] [data-brand-variant]')
    ).toHaveLength(0);
    const marks = container.querySelectorAll('[data-brand-variant="ov"]');
    expect(marks).toHaveLength(1);
    expect(marks[0]?.closest('[data-sidebar="footer"]')).not.toBeNull();
    expect(marks[0]?.closest('[data-sidebar-o-presence]')).not.toBeNull();
  });

  describe.each([
    ['customer', { pathname: APP_ROUTES.DASHBOARD, section: 'dashboard' }],
    ['demo', { pathname: '/demo', section: 'dashboard' }],
    ['library', { pathname: APP_ROUTES.LIBRARY, section: 'library' }],
    ['settings', { pathname: APP_ROUTES.SETTINGS, section: 'settings' }],
    ['admin workspaces', { pathname: APP_ROUTES.DASHBOARD, isAdmin: true }],
    ['ov', { pathname: APP_ROUTES.OV, section: 'ov', variant: 'ov' }],
  ] as const)('one O per sidebar: %s skin', (_skin, options) => {
    it('has exactly one O glyph, docked in the footer and hidden from assistive tech', () => {
      const { container } = renderUnifiedSidebar({ ...options });

      const presences = container.querySelectorAll('[data-sidebar-o-presence]');
      expect(presences).toHaveLength(1);
      expect(presences[0]?.closest('[data-sidebar="footer"]')).not.toBeNull();
      expect(
        presences[0]?.querySelectorAll('[data-brand-variant]')
      ).toHaveLength(1);
      expect(
        presences[0]
          ?.querySelector('[data-brand-variant]')
          ?.closest('[aria-hidden="true"]')
      ).not.toBeNull();
      expect(
        container.querySelectorAll(
          '[data-sidebar="header"] [data-brand-variant]'
        )
      ).toHaveLength(0);
      expect(
        screen.queryByRole('button', { name: 'Ask Jovie' })
      ).not.toBeInTheDocument();
    });
  });

  it('keeps only the collapse control in the icon rail header', () => {
    electronRuntimeMock.isElectronRuntime = false;
    const { container } = renderUnifiedSidebar({
      pathname: APP_ROUTES.DASHBOARD,
      section: 'dashboard',
    });

    // UnifiedSidebar.css removes this slot from the collapsed rail.
    expect(container.querySelector('[data-sidebar-brand-slot]')).not.toBeNull();
    expect(
      container.querySelector('[data-sidebar-brand-row] [data-brand-variant]')
    ).toBeNull();
  });
});

it('opts customer App into the Pen editorial dock and keeps the operator dock', () => {
  const { container, unmount } = renderUnifiedSidebar({
    pathname: APP_ROUTES.DASHBOARD,
    section: 'dashboard',
  });
  expect(container.querySelector('[data-sidebar="footer"]')).toContainElement(
    screen.getByTestId('sidebar-whats-new')
  );
  unmount();
  const operator = renderUnifiedSidebar({
    pathname: APP_ROUTES.OV,
    section: 'ov',
    variant: 'ov',
  });
  expect(
    operator.container.querySelector('[data-sidebar="footer"]')
  ).toContainElement(screen.getByTestId('sidebar-whats-new'));
});

it('hides the pen sidebar header on Electron when the titlebar owns chrome', () => {
  electronRuntimeMock.isElectronRuntime = true;
  try {
    const source = readFileSync(
      join(process.cwd(), 'components/organisms/UnifiedSidebar.tsx'),
      'utf8'
    );
    expect(source).toContain('hidePenSidebarHeader');
  } finally {
    electronRuntimeMock.isElectronRuntime = false;
  }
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
      document.querySelectorAll('[data-sidebar-header-actions="true"]').length >
        0
    ).toBe(expected.headerOwnsInbox);

    unmount();
  }
});
