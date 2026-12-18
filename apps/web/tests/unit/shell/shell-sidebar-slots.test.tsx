import { within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { SHELL_SIDEBAR_SLOTS } from '@/lib/app-shell/sidebar-ia';
import {
  renderUnifiedSidebar,
  resetUnifiedSidebarTestState,
} from '@/tests/unit/components/organisms/UnifiedSidebar.test-harness';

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

vi.mock('@/lib/queries/useOvieListsQuery', () => ({
  useOvieSidebarListsQuery: () => ({
    data: { lists: [], smartViews: [] },
    isLoading: false,
    isError: false,
  }),
  useCreateOvieListMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

describe.each([
  {
    workspace: 'customer' as const,
    options: { pathname: APP_ROUTES.DASHBOARD, section: 'dashboard' as const },
  },
  {
    workspace: 'ov' as const,
    options: {
      pathname: APP_ROUTES.ADMIN_NOW,
      section: 'ov' as const,
      variant: 'ov' as const,
      isAdmin: true,
    },
  },
])('shell sidebar slots ($workspace)', ({ options }) => {
  afterEach(() => {
    resetUnifiedSidebarTestState();
  });

  it('exposes the fixed slot contract without legacy identity rows', () => {
    const { container } = renderUnifiedSidebar(options);

    expect(container.querySelector('[data-sidebar-top-identity]')).toBeNull();
    expect(SHELL_SIDEBAR_SLOTS).toEqual([
      'titlebar',
      'primary',
      'followUp',
      'groups',
      'spacer',
      'footer',
    ]);

    const footer = container.querySelector('[data-sidebar="footer"]');
    expect(footer).not.toBeNull();
    expect(
      within(footer as HTMLElement).getByTestId('user-button')
    ).toBeInTheDocument();

    const nav = container.querySelector('nav');
    expect(nav).not.toBeNull();
    expect(nav!.className).not.toMatch(/\bflex-1\b/);
    expect(
      within(nav as HTMLElement).queryByRole('link', { name: /^Home —/ })
    ).toBeNull();

    expect(
      container.querySelector('[data-shell-sidebar-slot="spacer"]')
    ).not.toBeNull();
  });
});
