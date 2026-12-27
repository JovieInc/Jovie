import { act, render, screen } from '@testing-library/react';
import { ThemeProvider, useTheme } from 'next-themes';
import { lazy, type ReactNode, Suspense } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// patches/next-themes@0.4.6.patch keeps the context value stable when the
// device's setting cannot affect it (JOV-18065). Upstream publishes a new,
// identical value as soon as it reads a light device, which sends a page that
// React is still hydrating back to its loading screen.

type DeviceListener = (event: { matches: boolean }) => void;

let deviceIsDark = false;
const deviceListeners = new Set<DeviceListener>();

function setDevice(dark: boolean) {
  deviceIsDark = dark;
  for (const listener of deviceListeners) listener({ matches: dark });
}

function ForcedDark({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ThemeProvider
      attribute='class'
      forcedTheme='dark'
      defaultTheme='dark'
      enableSystem={false}
      storageKey='jovie-theme'
    >
      {children}
    </ThemeProvider>
  );
}

function Resolved() {
  return <output>{useTheme().resolvedTheme}</output>;
}

beforeEach(() => {
  deviceIsDark = false;
  deviceListeners.clear();
  localStorage.clear();
  document.documentElement.className = '';
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return deviceIsDark;
    },
    addListener: (listener: DeviceListener) => deviceListeners.add(listener),
    removeListener: (listener: DeviceListener) =>
      deviceListeners.delete(listener),
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('next-themes startup patch', () => {
  it('keeps a hydrating page up on a light device when dark is forced', async () => {
    const Page = () => {
      useTheme();
      return <main>Tasks</main>;
    };
    const tree = (Content: React.ComponentType) => (
      <ForcedDark>
        <div>
          <Suspense fallback={<p>Loading your workspace</p>}>
            <Content />
          </Suspense>
        </div>
      </ForcedDark>
    );
    const container = document.createElement('div');
    document.body.append(container);
    container.innerHTML = renderToString(tree(Page));

    let finishLoading = (_: { default: typeof Page }) => {};
    const PendingPage = lazy(
      () =>
        new Promise<{ default: typeof Page }>(resolve => {
          finishLoading = resolve;
        })
    );
    const root = await act(async () =>
      hydrateRoot(container, tree(PendingPage))
    );

    expect(container.textContent).toContain('Tasks');
    expect(container.textContent).not.toContain('Loading your workspace');

    await act(async () => finishLoading({ default: Page }));
    expect(container.textContent).toContain('Tasks');
    await act(async () => root.unmount());
  });

  it('publishes one value when dark is forced, whatever the device does', () => {
    const values = new Set<unknown>();
    const Probe = () => {
      values.add(useTheme());
      return null;
    };
    render(
      <ForcedDark>
        <Probe />
      </ForcedDark>
    );
    act(() => setDevice(true));
    act(() => setDevice(false));

    expect(values.size).toBe(1);
    expect(document.documentElement).toHaveClass('dark');
  });

  it('still follows the device when the page allows it', () => {
    render(
      <ThemeProvider attribute='class' defaultTheme='system' enableSystem>
        <Resolved />
      </ThemeProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('light');
    expect(document.documentElement).toHaveClass('light');

    act(() => setDevice(true));
    expect(screen.getByRole('status')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');
  });

  it('still applies a saved choice over the device setting', () => {
    localStorage.setItem('theme', 'light');
    deviceIsDark = true;
    render(
      <ThemeProvider attribute='class' defaultTheme='system' enableSystem>
        <Resolved />
      </ThemeProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('light');
    expect(document.documentElement).toHaveClass('light');
  });
});
