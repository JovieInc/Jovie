import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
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
    expect(rail).toHaveAttribute('data-collapsible', 'icon');
    expect(rail?.querySelector('[data-testid="dashboard-nav"]')).not.toBeNull();
    expect(
      index.querySelector('[data-sidebar-contextual-list]')
    ).toHaveTextContent('First Frost pitch');
  });

  it('keeps the ordinary folded rail when the sidebar is closed', () => {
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
