import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { PRODUCT_ONTOLOGY } from '@/data/productOntology';
import {
  resolveShellSidebarCanonicalNavigation,
  resolveShellSidebarFollowUpNavigation,
} from '@/lib/app-shell/sidebar-ia';
import {
  electronRuntimeMock,
  renderUnifiedSidebar,
  resetUnifiedSidebarTestState,
  userButtonPropsMock,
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

vi.mock('@/components/shell/HeaderSearchSurfaceFromContext', async () =>
  (await import('./UnifiedSidebar.mock-factories')).headerSearchSurfaceMock()
);

vi.mock('@/components/organisms/user-button', async () =>
  (await import('./UnifiedSidebar.mock-factories')).userButtonMock()
);

vi.mock('@/components/organisms/SidebarDockBridge', async () =>
  (await import('./UnifiedSidebar.mock-factories')).sidebarDockBridgeMock()
);

vi.mock('@/lib/queries/useOvieListsQuery', () => ({
  useOvieSidebarListsQuery: () => ({
    data: { lists: [], smartViews: [] },
    isLoading: false,
    isError: false,
  }),
  useCreateOvieListMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

describe('UnifiedSidebar operator navigation', () => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('renders shared DashboardNav with OV workspace IA', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.ADMIN_OPS,
      section: 'ov',
      variant: 'ov',
      isAdmin: true,
    });

    expect(screen.getByTestId('ov-shell-nav')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-nav')).not.toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'OV Navigation' })
    ).toBeInTheDocument();
    // One search, the sidebar's first row, shared with Jovie (JOV-16959).
    expect(
      document.querySelector('[data-sidebar-search-row="global"]')
    ).toContainElement(screen.getByRole('button', { name: 'Search Sidebar' }));
    expect(
      screen.getByRole('button', { name: 'Tim White account' })
    ).toHaveAttribute('data-sidebar-account', '');
    expect(userButtonPropsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ showUserInfo: true, profileHref: undefined })
    );
  });

  it('lists mirrored shell primary and follow-up destinations', () => {
    const expectedPrimary = resolveShellSidebarCanonicalNavigation('ov');
    const expectedFollowUp = resolveShellSidebarFollowUpNavigation('ov');

    renderUnifiedSidebar({
      pathname: APP_ROUTES.ADMIN_NOW,
      section: 'ov',
      variant: 'ov',
      isAdmin: true,
    });

    const navigation = screen.getByRole('navigation', {
      name: 'OV Navigation',
    });
    for (const item of [...expectedPrimary, ...expectedFollowUp]) {
      expect(
        within(navigation).getByRole('link', { name: item.name })
      ).toHaveAttribute('href', item.href);
    }
    expect(
      within(navigation).queryByRole('button', { name: 'Tools' })
    ).not.toBeInTheDocument();
    expect(
      within(navigation).queryByRole('button', { name: 'Company' })
    ).not.toBeInTheDocument();
  });

  it('marks only the matching profile slot current on Fleet routes', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.ADMIN_OPERATIONS,
      section: 'ov',
      isAdmin: true,
    });

    const navigation = screen.getByRole('navigation', {
      name: 'OV Navigation',
    });
    const profileLink = within(navigation).getByRole('link', {
      name: PRODUCT_ONTOLOGY.identity.label,
    });
    expect(profileLink).toHaveAttribute('href', APP_ROUTES.ADMIN_OPERATIONS);
    expect(
      within(navigation).getByRole('link', {
        name: PRODUCT_ONTOLOGY.work.label,
      })
    ).not.toHaveAttribute('aria-current');
    expect(navigation.querySelectorAll('[aria-current="page"]')).toHaveLength(
      1
    );
    expect(profileLink).toHaveAttribute('aria-current', 'page');
  });

  it('keeps Jovie-mode admin routes on the same customer navigation contract', () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.LEGACY_ADMIN,
      section: 'admin',
    });

    expect(screen.getByTestId('dashboard-nav')).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'OV Navigation' })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('operator-lists-nav')).not.toBeInTheDocument();
  });

  it('renders founder lists outside the OV navigation landmark', async () => {
    renderUnifiedSidebar({
      pathname: APP_ROUTES.ADMIN_OPS,
      section: 'ov',
      isAdmin: true,
    });
    const operatorNavigation = screen.getByRole('navigation', {
      name: 'OV Navigation',
    });
    const lists = await screen.findByTestId('operator-lists-nav');
    expect(operatorNavigation).not.toContainElement(lists);
  });

  it('restores named operator actions when reopening the hidden sidebar', async () => {
    electronRuntimeMock.isElectronRuntime = false;
    renderUnifiedSidebar({
      pathname: APP_ROUTES.ADMIN_OPS,
      section: 'ov',
      isAdmin: true,
      sidebarDefaultOpen: false,
    });

    const lists = await screen.findByTestId('operator-lists-nav');
    expect(lists.closest('#shell-left-rail')).toHaveAttribute('inert');
    expect(screen.queryByRole('button', { name: 'New List' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    const create = screen.getByRole('button', { name: 'New List' });
    expect(create).toBeVisible();
    fireEvent.click(create);
    expect(
      screen.getByRole('textbox', { name: 'New List Name' })
    ).toHaveFocus();
  });
});
