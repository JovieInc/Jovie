import { TooltipProvider } from '@jovie/ui';
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardDataProvider,
  useDashboardData,
  useOptionalDashboardData,
} from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { DEMO_DASHBOARD_DATA } from '@/components/features/demo/mock-dashboard-data';
import type { ElectronAPI } from '@/lib/desktop/electron-bridge';
import { AppShellSkeleton } from './AppShellSkeleton';
import { DesktopTitlebar } from './DesktopTitlebar';
import { SidebarContext } from './sidebar/context';

const runtime = vi.hoisted(() => ({ electron: true }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/chat',
}));

vi.mock('@/lib/desktop/electron-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-runtime')>()),
  isElectronRuntime: () => runtime.electron,
  useIsElectronRuntime: () => runtime.electron,
}));

vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  useIsElectronRuntime: () => runtime.electron,
  useDesktopBuildIdentity: () => undefined,
  useDesktopNavigation: () => ({
    canGoBack: false,
    canGoForward: false,
    goBack: vi.fn(),
    goForward: vi.fn(),
  }),
}));

class CaptureBoundary extends Component<
  { readonly onError: (error: Error) => void; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

describe('AppShellSkeleton in the desktop shell', () => {
  beforeEach(() => {
    runtime.electron = true;
  });

  it('renders the desktop titlebar before the dashboard data provider mounts', async () => {
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        platform: 'darwin',
        electronVersion: '45.3.3',
        onUpdateAvailable: vi.fn(),
        onUpdateDownloaded: vi.fn(),
        installUpdateAndRestart: vi.fn(),
        goBack: vi.fn(async () => {}),
        goForward: vi.fn(async () => {}),
        onNavStateChanged: vi.fn(() => vi.fn()),
      } satisfies ElectronAPI,
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const errors: Error[] = [];

    render(
      <CaptureBoundary onError={error => errors.push(error)}>
        <AppShellSkeleton />
      </CaptureBoundary>
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    await waitFor(() => {
      expect(
        errors.length > 0 ||
          document.querySelector('[data-testid="electron-titlebar-row"]') !==
            null
      ).toBe(true);
    });
    expect(errors.map(error => error.message)).toEqual([]);
    expect(
      document.querySelector('[data-testid="electron-titlebar-row"]')
    ).not.toBeNull();
  });

  it('renders no desktop titlebar in the browser', async () => {
    runtime.electron = false;
    render(<AppShellSkeleton />);
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(
      document.querySelector('[data-testid="electron-titlebar-row"]')
    ).toBeNull();
  });

  function renderTitlebarWithInbox(open: boolean) {
    render(
      <DashboardDataProvider
        value={{
          ...DEMO_DASHBOARD_DATA,
          inboxNavigation: { state: 'available', pendingCount: 3 },
        }}
      >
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
      </DashboardDataProvider>
    );
  }

  it('shows the inbox count from a real provider while the sidebar is open', () => {
    renderTitlebarWithInbox(true);

    expect(
      screen.getByRole('link', { name: /3 Items Need Attention/ })
    ).toBeInTheDocument();
  });

  it('shows no inbox bell while the sidebar is collapsed', () => {
    renderTitlebarWithInbox(false);

    expect(screen.getByTestId('electron-sidebar-toggle')).toBeInTheDocument();
    expect(
      screen.queryByTestId('electron-titlebar-inbox-bell')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Items Need Attention/ })
    ).not.toBeInTheDocument();
  });
});

describe('dashboard data hooks', () => {
  it('keeps the strict hook throwing without a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useDashboardData())).toThrow(
      'useDashboardData must be used within a DashboardDataProvider'
    );
  });

  it('returns null from the optional hook without a provider', () => {
    expect(renderHook(() => useOptionalDashboardData()).result.current).toBe(
      null
    );
  });
});
