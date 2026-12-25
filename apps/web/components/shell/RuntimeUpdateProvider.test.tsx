import {
  act,
  fireEvent,
  render,
  render as renderRTL,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesktopUpdateContext } from '@/components/organisms/desktop-update/DesktopUpdateProvider';
import { renderDashboardNav } from '@/tests/utils/dashboard-nav-test-support';
import { UpdateProbe } from '@/tests/utils/RuntimeUpdateProbe';
import { RuntimeUpdateProvider } from './RuntimeUpdateProvider';

const state = vi.hoisted(() => ({
  desktop: true,
  available: false,
  downloaded: false,
  mismatch: false,
  install: vi.fn(async () => true),
}));
vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  useIsElectronRuntime: () => state.desktop,
  useDesktopUpdate: () => ({
    available: state.available,
    downloaded: state.downloaded,
    install: state.install,
  }),
}));
vi.mock('@/lib/hooks/useVersionMonitor', () => ({
  useVersionMonitor: () => ({
    hasMismatch: state.mismatch,
    mismatchInfo: { newVersion: '26.9.1' },
  }),
}));
function Surface({ inbox = true }: { inbox?: boolean }) {
  return (
    <RuntimeUpdateProvider>
      {state.desktop && <UpdateProbe />}
      <main data-testid='page-content'>{inbox ? 'Inbox' : 'Chat'}</main>
    </RuntimeUpdateProvider>
  );
}
beforeEach(() => {
  Object.assign(state, {
    desktop: true,
    available: false,
    downloaded: false,
    mismatch: false,
  });
  state.install.mockReset();
  state.install.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());
function DesktopUpdateProbe() {
  const ctx = useDesktopUpdateContext();
  return (
    <span data-testid='desktop-update-state'>{ctx?.state.state ?? 'none'}</span>
  );
}

describe('runtime updates in the shell corner pill', () => {
  it('exposes the desktop update context to descendants (unsupported on web)', () => {
    render(
      <RuntimeUpdateProvider>
        <DesktopUpdateProbe />
      </RuntimeUpdateProvider>
    );
    expect(screen.getByTestId('desktop-update-state')).toHaveTextContent(
      'unsupported'
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the desktop update off the Inbox bell and out of the corner', () => {
    state.available = true;
    state.downloaded = true;
    const { queryByRole } = renderDashboardNav({
      renderFn: ui =>
        render(<RuntimeUpdateProvider>{ui}</RuntimeUpdateProvider>),
      overrides: { inboxNavigation: { state: 'empty', pendingCount: 0 } },
    });
    expect(
      queryByRole('link', { name: /App Update Available/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Restart Jovie to update' })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('runtime-update-pill')).not.toBeInTheDocument();
    expect(screen.getByTestId('runtime-update-status')).toHaveTextContent(
      'Restart Jovie to update'
    );
  });

  it('does not show a notification without a real update', () => {
    render(<Surface />);
    expect(screen.queryByTestId('runtime-update-pill')).not.toBeInTheDocument();
  });

  it('keeps one live status region mounted so the update is announced', () => {
    const { rerender } = render(<Surface />);
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    state.available = true;
    state.downloaded = true;
    rerender(<Surface />);
    // Same node, now with text: assistive tech announces the change.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).not.toBeEmptyDOMElement();
    expect(screen.queryByTestId('runtime-update-pill')).not.toBeInTheDocument();
  });
  it('renders web update status outside the page content area', () => {
    state.desktop = false;
    state.mismatch = true;
    render(<Surface />);
    const pill = screen.getByTestId('runtime-update-pill');
    expect(pill).toHaveClass('fixed');
    expect(screen.getByTestId('page-content')).not.toContainElement(pill);
    expect(screen.getByTestId('page-content')).not.toHaveTextContent(
      /Jovie to update|Updating Jovie/
    );
  });
  it('keeps a downloaded update pending across route views and installs only on explicit action', () => {
    state.available = true;
    state.downloaded = true;
    const { rerender } = render(<Surface inbox={false} />);
    rerender(<Surface />);
    expect(state.install).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Restart Jovie to update' })
    );
    expect(state.install).toHaveBeenCalledOnce();
    expect(
      screen.getByRole('button', { name: 'Updating Jovie…' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Updating Jovie…' })
    ).toHaveAccessibleDescription(
      'Installing the update and restarting Jovie…'
    );
  });
  it('allows retry after a deferred desktop install failure', async () => {
    state.available = true;
    state.downloaded = true;
    let settleInstall: ((started: boolean) => void) | undefined;
    state.install.mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          settleInstall = resolve;
        })
    );
    render(<Surface />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Restart Jovie to update' })
    );
    expect(
      screen.getByRole('button', { name: 'Updating Jovie…' })
    ).toBeDisabled();

    await act(async () => settleInstall?.(false));
    const retry = screen.getByRole('button', {
      name: 'Restart Jovie to update',
    });
    expect(retry).toBeEnabled();
    expect(retry).toHaveAccessibleDescription(
      'Install the available update when you are ready.'
    );
    fireEvent.click(retry);
    expect(state.install).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('button', { name: 'Updating Jovie…' })
    ).toBeDisabled();
  });
  it('restores the retry action if the desktop install promise rejects', async () => {
    state.available = true;
    state.downloaded = true;
    state.install.mockRejectedValueOnce(new Error('IPC channel closed'));
    render(<Surface />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Restart Jovie to update' })
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Restart Jovie to update' })
      ).toBeEnabled()
    );
  });
  it('prevents restart while the download is incomplete', () => {
    state.available = true;
    render(<Surface />);
    expect(
      screen.getByRole('button', { name: 'Downloading Jovie update…' })
    ).toBeDisabled();
    expect(state.install).not.toHaveBeenCalled();
  });
  it('keeps the pill off desktop even without children', () => {
    state.available = true;
    state.downloaded = true;
    renderRTL(
      <RuntimeUpdateProvider>
        <div />
      </RuntimeUpdateProvider>
    );
    expect(screen.queryByTestId('runtime-update-pill')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Restart Jovie to update'
    );
  });
  it('exposes the existing browser version mismatch in the same destination', () => {
    state.desktop = false;
    state.mismatch = true;
    render(<Surface />);
    expect(
      screen.getByRole('button', { name: 'Reload Jovie to update' })
    ).toHaveAccessibleDescription(
      'New Version Available (v26.9.1). Reload when ready.'
    );
  });
  it('reloads a browser update only after its explicit action', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    state.desktop = false;
    state.mismatch = true;
    render(<Surface />);
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Reload Jovie to update' })
    );
    expect(reload).toHaveBeenCalledOnce();
  });
});
