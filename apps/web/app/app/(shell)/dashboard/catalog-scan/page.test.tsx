import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CatalogScanPage from './page';

const mocks = vi.hoisted(() => ({
  loadAppShellRouteContext: vi.fn(),
  scanCatalog: vi.fn(),
}));

vi.mock('../../app-shell-route-context', () => mocks);
vi.mock('./actions', () => mocks);

describe('CatalogScanPage', () => {
  it('scans the active profile and shows results from both providers', async () => {
    mocks.loadAppShellRouteContext.mockResolvedValue({
      ok: true,
      activeIdentityId: 'artist',
    });
    let finishScan: (result: unknown) => void = () => {};
    mocks.scanCatalog.mockImplementation(
      () =>
        new Promise(resolve => {
          finishScan = resolve;
        })
    );
    render(await CatalogScanPage());

    const button = screen.getByRole('button', { name: 'Scan Catalog' });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Scanning linked catalogs'
    );
    expect(mocks.scanCatalog.mock.calls[0]?.[0]).toBe('artist');

    finishScan({
      status: 'scanned',
      appleMusic: {
        status: 'loaded',
        releases: [{ id: 'album', title: 'Summer EP' }],
        limited: true,
      },
      musicBrainz: { status: 'unavailable' },
    });

    expect(await screen.findByText('Summer EP')).toBeInTheDocument();
    expect(
      screen.getByText('Showing up to the first 25 releases.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('MusicBrainz is unavailable. Try scanning again later.')
    ).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it('explains how to get started when no profile is selected', async () => {
    mocks.loadAppShellRouteContext.mockResolvedValue({
      ok: true,
      activeIdentityId: null,
    });
    render(await CatalogScanPage());

    expect(
      screen.getByText('Select an artist profile to start a scan.')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Scan Catalog' })
    ).not.toBeInTheDocument();
  });
});
