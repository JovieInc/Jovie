/**
 * @vitest-environment jsdom
 * JOV-6683: the update modal renders each updater state (available,
 * downloading, ready, error) and routes its actions to the right callback.
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  availableUpdate,
  downloadingUpdate,
} from '@/lib/desktop/desktop-updates.test-utils';
import {
  DesktopUpdateModal,
  DesktopUpdateModalView,
} from './DesktopUpdateModal';

const NOTES_URL = 'https://jov.ie/changelog';
const available = availableUpdate('26.9.16');

function renderView(
  state: Parameters<typeof DesktopUpdateModalView>[0]['state'],
  overrides: Partial<Parameters<typeof DesktopUpdateModalView>[0]> = {}
) {
  const props = {
    open: true,
    state,
    notes: null,
    loading: false,
    onDownload: vi.fn(),
    onInstall: vi.fn(),
    onRetry: vi.fn(),
    onLater: vi.fn(),
    ...overrides,
  };
  render(<DesktopUpdateModalView {...props} />);
  return props;
}

describe('DesktopUpdateModalView', () => {
  it('shows release notes and starts the download from the available state', async () => {
    const props = renderView(available, {
      notes: { summary: 'Ship it', items: ['Faster sync'] },
    });
    expect(
      screen.getByRole('heading', { name: 'Update Available' })
    ).toBeInTheDocument();
    expect(screen.getByTitle('26.9.16')).toBeInTheDocument();
    expect(screen.getByText('Faster sync')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(props.onDownload).toHaveBeenCalledTimes(1);
  });

  it('writes the notes heading without forced capitals and focuses the primary action', () => {
    renderView(available, {
      notes: { summary: 'Ship it', items: ['Faster sync'] },
    });
    expect(screen.getByText("What's New")).not.toHaveClass('uppercase');
    expect(screen.getByRole('button', { name: 'Download' })).toHaveFocus();
  });

  it('links to release notes when none were fetched and dismisses via Later', async () => {
    const props = renderView(available);
    expect(
      screen.getByRole('link', { name: 'Read the Release Notes' })
    ).toHaveAttribute('href', NOTES_URL);
    // JOV-9023: settled content sizes the body; the fallback link must not
    // sit in a fixed-height region with a ~250px empty expanse under it.
    const region = screen.getByTestId('desktop-update-notes');
    expect(region).toHaveClass('max-h-48');
    expect(region).not.toHaveClass('h-48');

    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(props.onLater).toHaveBeenCalledTimes(1);
  });

  it('renders download progress with the version, size and speed', () => {
    const props = renderView(
      {
        ...downloadingUpdate(42),
        transferredBytes: 84 * 1024 * 1024,
        totalBytes: 200 * 1024 * 1024,
        bytesPerSecond: 12 * 1024 * 1024,
      },
      { version: '26.9.16' }
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '42'
    );
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Downloading Update');
    expect(screen.getByRole('status')).not.toHaveTextContent('42%');
    expect(screen.getByTitle('26.9.16')).toBeInTheDocument();
    expect(screen.getByText('84 MB of 200 MB')).toBeInTheDocument();
    expect(screen.getByText('12 MB/s')).toBeInTheDocument();
    expect(screen.getByText('84 MB of 200 MB')).toHaveClass('tabular-nums');
    expect(screen.getByText('12 MB/s')).toHaveClass('tabular-nums');
    expect(
      screen.getByRole('button', { name: 'Continue Working' })
    ).toBeInTheDocument();
    expect(props.onDownload).not.toHaveBeenCalled();
  });

  it('formats the release date and reserves space while notes load', () => {
    renderView(
      { ...available, releaseDate: '2026-09-27T05:33:26Z' },
      { loading: true }
    );
    expect(screen.getByText('Released Sep 27')).toBeInTheDocument();
    expect(
      screen.getByTestId('desktop-update-notes').querySelector('[aria-hidden]')
    ).not.toBeNull();
    // The loading skeleton keeps the fixed region so the modal does not
    // resize when the notes arrive (JOV-9023 keeps that for loading only).
    expect(screen.getByTestId('desktop-update-notes')).toHaveClass('h-48');
    expect(screen.getByTestId('desktop-update-notes')).not.toHaveTextContent(
      /^0$/
    );
    expect(screen.getByRole('button', { name: 'Download' })).toHaveFocus();
  });

  it('offers restart in the ready state and retry in the error state', async () => {
    const ready = renderView({ state: 'ready', version: '26.9.16' });
    expect(
      screen.getByRole('heading', { name: 'Update Ready' })
    ).toBeInTheDocument();
    expect(screen.getByTitle('26.9.16')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Restart To Update' })
    );
    expect(ready.onInstall).toHaveBeenCalledTimes(1);

    const error = renderView({
      state: 'error',
      message: 'offline',
      retryable: true,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(error.onRetry).toHaveBeenCalledTimes(1);
  });

  it('does not offer a retry that cannot work', () => {
    renderView({ state: 'error', message: 'signature', retryable: false });
    expect(screen.getByText('Update Did Not Download')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try Again' })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/jov\.ie\/download/)).toBeInTheDocument();
  });
});

describe('DesktopUpdateModal', () => {
  it('renders nothing for non-actionable states', () => {
    render(
      <DesktopUpdateModal
        open
        state={{ state: 'idle' }}
        onDownload={vi.fn()}
        onInstall={vi.fn()}
        onRetry={vi.fn()}
        onLater={vi.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('DesktopUpdateModalView scroll region (JOV-8873)', () => {
  it('makes the release-notes scroll region keyboard focusable', () => {
    renderView(available, {
      notes: { summary: 'Ship it', items: ['Faster sync'] },
    });
    expect(screen.getByTestId('desktop-update-notes')).toHaveAttribute(
      'tabindex',
      '0'
    );
  });
});
