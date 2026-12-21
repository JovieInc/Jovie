import { act, render, waitFor } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@/lib/desktop/electron-bridge';
import { AppShellSkeleton } from './AppShellSkeleton';

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/chat',
}));

vi.mock('@/lib/desktop/electron-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-runtime')>()),
  isElectronRuntime: () => true,
  useIsElectronRuntime: () => true,
}));

vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  useIsElectronRuntime: () => true,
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
});
