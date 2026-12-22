import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopTitlebar } from '@/components/organisms/DesktopTitlebar';
import { SidebarContext } from '@/components/organisms/sidebar/context';

const electronRuntimeMock = vi.hoisted(() => ({
  isElectronRuntime: true,
}));

vi.mock('@/lib/desktop/electron-bridge', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/desktop/electron-bridge')>();
  return {
    ...actual,
    useIsElectronRuntime: () => electronRuntimeMock.isElectronRuntime,
    useDesktopNavigation: () => ({
      canGoBack: false,
      canGoForward: false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    }),
  };
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/app',
}));

vi.mock('@/contexts/ShellSidebarOverrideContext', () => ({
  useShellSidebarOverride: () => null,
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({
    inboxNavigation: { state: 'empty', pendingCount: 0 },
  }),
  useOptionalDashboardData: () => ({
    inboxNavigation: { state: 'empty', pendingCount: 0 },
  }),
}));

describe('DesktopTitlebar Pen rail inbox', () => {
  beforeEach(() => {
    electronRuntimeMock.isElectronRuntime = true;
  });

  function renderTitlebar(open: boolean) {
    render(
      <SidebarContext.Provider
        value={{
          state: open ? 'open' : 'closed',
          open,
          isPreview: false,
          isFloating: false,
          setOpen: vi.fn(),
          openMobile: false,
          setOpenMobile: vi.fn(),
          isMobile: false,
          toggleSidebar: vi.fn(),
        }}
      >
        <TooltipProvider>
          <DesktopTitlebar />
        </TooltipProvider>
      </SidebarContext.Provider>
    );
  }

  it('keeps the inbox bell on the same titlebar row as history controls', () => {
    renderTitlebar(true);

    const cell = screen.getByTestId('electron-titlebar-sidebar-cell');
    const bell = screen.getByTestId('electron-titlebar-inbox-bell');
    expect(cell).toContainElement(bell);
    expect(cell).toContainElement(
      screen.getByTestId('electron-sidebar-toggle')
    );
    expect(cell).toContainElement(screen.getByTestId('electron-nav-back'));
  });

  it('drops the bell with the collapsed rail so it cannot cover the page title', () => {
    renderTitlebar(false);

    expect(
      screen.queryByTestId('electron-titlebar-inbox-bell')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('electron-sidebar-toggle')).toHaveClass(
      'shrink-0'
    );
    expect(screen.getByTestId('electron-nav-forward')).toBeInTheDocument();
  });
});
