/**
 * @vitest-environment jsdom
 * Passive update events must preserve the person's work and focus. Details
 * open only from an explicit action, including after a workspace remount.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { banner } from '@/components/feedback/banner-store';
import {
  availableUpdate as available,
  downloadingUpdate,
  installDesktopUpdateBridge as installBridge,
  uninstallDesktopUpdateBridge,
} from '@/lib/desktop/desktop-updates.test-utils';
import {
  DesktopUpdateProvider,
  useDesktopUpdateContext,
} from './DesktopUpdateProvider';

function ContextProbe() {
  const ctx = useDesktopUpdateContext();
  return (
    <div>
      <span data-testid='update-state'>{ctx?.state.state ?? 'no-context'}</span>
      <label htmlFor='working-draft'>Message</label>
      <input id='working-draft' />
      <button type='button' onClick={() => ctx?.openModal()}>
        Open modal
      </button>
    </div>
  );
}

beforeEach(() => {
  banner.dismiss();
  uninstallDesktopUpdateBridge();
  window.sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ summary: 'Ship it', items: ['Faster sync'] }),
          { status: 200 }
        )
    )
  );
});

afterEach(() => {
  uninstallDesktopUpdateBridge();
  vi.unstubAllGlobals();
});

describe('DesktopUpdateProvider', () => {
  it('keeps the update modal module out of the provider graph (JOV-12023)', () => {
    // #24725 named this the remaining eager desktop edge; the modal must stay
    // a deferred import so browser initial chunks never carry it.
    const source = readFileSync(
      path.join(__dirname, 'DesktopUpdateProvider.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(
      /import \{ DesktopUpdateModal \} from '\.\/DesktopUpdateModal'/
    );
    expect(source).toMatch(/import\('\.\/DesktopUpdateModal'/);
  });

  it('renders nothing update-related on web (no bridge)', async () => {
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );
    expect(screen.getByTestId('update-state')).toHaveTextContent('unsupported');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps typing uninterrupted throughout passive update events', async () => {
    const { emit } = installBridge({ state: 'idle' });
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );
    // Wait for the real deferred module, not a machine-speed-dependent
    // first-time Vite transform inside Testing Library's dialog timeout.
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    const draft = screen.getByRole('textbox', { name: 'Message' });
    await userEvent.type(draft, 'A message in progress');

    for (const phase of [
      { state: 'checking' } as const,
      available('26.9.16'),
      downloadingUpdate(42),
      { state: 'ready', version: '26.9.16' } as const,
      { state: 'error', message: 'offline', retryable: true } as const,
      available('26.9.17'),
    ]) {
      act(() => emit(phase));
      expect(screen.getByTestId('update-state')).toHaveTextContent(phase.state);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(draft).toHaveFocus();
      expect(draft).toHaveValue('A message in progress');
    }

    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Update Available')).toBeInTheDocument();
    expect(screen.getByTitle('26.9.17')).toBeInTheDocument();

    // Explicitly opened details may follow a download without losing its version.
    act(() => emit(downloadingUpdate(10)));
    expect(await screen.findByText('Downloading Update')).toBeInTheDocument();
    expect(screen.getByTitle('26.9.17')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Continue Working' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    await userEvent.click(draft);
    // Re-checks and newer versions continue quietly after details are closed.
    act(() => emit({ state: 'checking' }));
    act(() => emit(available('26.9.18')));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(draft).toHaveFocus();
    expect(draft).toHaveValue('A message in progress');
  });

  it('keeps ready updates quiet across a workspace remount and opens on request', async () => {
    const { emit } = installBridge({ state: 'idle' });
    const view = render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );

    act(() => emit(available('26.10.17')));
    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    act(() => emit(downloadingUpdate(50)));
    act(() => emit({ state: 'ready', version: '26.10.17' }));
    expect(await screen.findByText('Update Ready')).toBeInTheDocument();
    expect(screen.getByTitle('26.10.17')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );

    // Workspace switch: the shell remounts this provider in the same session.
    view.unmount();
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );
    // A re-check replays available for the same version before ready
    // returns; each phase must flush so the replay is actually observed.
    act(() => emit({ state: 'checking' }));
    act(() => emit(available('26.10.17')));
    act(() => emit({ state: 'ready', version: '26.10.17' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // A new build also stays in the sidebar until explicitly opened.
    act(() => emit({ state: 'checking' }));
    act(() => emit(available('26.10.18')));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Update Available')).toBeInTheDocument();
    expect(screen.getByTitle('26.10.18')).toBeInTheDocument();
  });

  it('leaves notices untouched and permits explicit update recovery', async () => {
    const { emit } = installBridge({ state: 'idle' });
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );
    act(() => {
      banner.warning('Review notification permission', { id: 'permission' });
      emit(available('26.10.16'));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(banner.getActiveBanner()?.id).toBe('permission');
    act(() => banner.dismiss('permission'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => {
      emit({ state: 'error', message: 'offline', retryable: true });
      banner.error('Update failed', { id: 'sidebar-update-error' });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(banner.getActiveBanner()?.id).toBe('desktop-update-modal');
    expect(
      banner.getBanners().some(item => item.id === 'sidebar-update-error')
    ).toBe(true);
  });

  it('opens from the context trigger and retries after an error', async () => {
    const { bridge, emit } = installBridge({ state: 'idle' });
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );

    act(() => emit({ state: 'error', message: 'offline', retryable: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(bridge.check).toHaveBeenCalledTimes(1);

    act(() => emit(downloadingUpdate(42)));
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
  });

  it('releases a queued notice while explicit retry is checking without visible details', async () => {
    const { emit } = installBridge({ state: 'idle' });
    render(
      <DesktopUpdateProvider>
        <ContextProbe />
      </DesktopUpdateProvider>
    );
    act(() => {
      banner.warning('Review notification permission', { id: 'permission' });
      emit({ state: 'error', message: 'offline', retryable: true });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
    await screen.findByRole('dialog');
    expect(banner.getActiveBanner()?.id).toBe('desktop-update-modal');
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    act(() => emit({ state: 'checking' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(banner.getActiveBanner()?.id).toBe('permission');

    // The ongoing explicit check may still show the details it discovers.
    act(() => emit(available('26.11.20')));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it.each(['idle', 'not-available', 'unsupported'] as const)(
    'closes the explicit request after %s and leaves later passive updates quiet',
    async terminal => {
      const { bridge, emit } = installBridge({ state: 'idle' });
      const view = render(
        <DesktopUpdateProvider>
          <ContextProbe />
        </DesktopUpdateProvider>
      );
      act(() => {
        banner.warning('Review notification permission', { id: 'permission' });
        emit({ state: 'error', message: 'offline', retryable: true });
      });
      await userEvent.click(screen.getByRole('button', { name: 'Open modal' }));
      await screen.findByRole('dialog');
      await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      act(() => emit({ state: 'checking' }));
      if (terminal === 'unsupported') {
        uninstallDesktopUpdateBridge();
        view.rerender(
          <DesktopUpdateProvider>
            <ContextProbe />
          </DesktopUpdateProvider>
        );
        Object.defineProperty(window, 'jovieDesktop', {
          configurable: true,
          writable: true,
          value: { updates: bridge },
        });
      } else act(() => emit({ state: terminal }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(banner.getActiveBanner()?.id).toBe('permission');

      const draft = screen.getByRole('textbox', { name: 'Message' });
      await userEvent.type(draft, 'Back to work');
      act(() => emit(available('26.11.21')));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(draft).toHaveFocus();
      expect(draft).toHaveValue('Back to work');
      expect(banner.getActiveBanner()?.id).toBe('permission');
    }
  );
});
