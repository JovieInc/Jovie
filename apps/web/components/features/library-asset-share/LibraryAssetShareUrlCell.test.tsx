import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryAssetShareUrlCell } from './LibraryAssetShareUrlCell';

const asset = {
  id: 'release-1',
  title: 'Take Me Over',
  smartLinkPath: '/tim/take-me-over',
  profileVisibility: 'hidden',
} as LibraryReleaseAsset;

const share = {
  assetId: asset.id,
  visibility: 'private',
  shareSlug: 'take-me-over',
  accessToken: 'token-1',
  shareUrl: 'https://jov.ie/p/token-1',
  tokenRevokedAt: null,
} satisfies LibraryAssetShareViewModel;

describe('LibraryAssetShareUrlCell', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(
      <LibraryAssetShareUrlCell
        iconOnly
        asset={{ ...asset, visitorBlocker }}
        share={share}
      />
    );
    expect(screen.getByText(visitorBlocker.message)).toHaveAttribute(
      'href',
      visitorBlocker.href
    );
    expect(
      screen.queryByRole('button', {
        name: /copy (smart|track|tip|share) link/i,
      })
    ).toBeNull();
  });
  it('copies from the keyboard without displaying the URL or activating the row', async () => {
    const user = userEvent.setup();
    const write = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    const onRowClick = vi.fn();
    const { container } = render(
      <LibraryAssetShareUrlCell iconOnly asset={asset} share={share} />
    );
    document.body.addEventListener('click', onRowClick);
    expect(container).toHaveTextContent(/^$/);
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    document.body.removeEventListener('click', onRowClick);
    expect(write).toHaveBeenCalledWith(
      'https://jov.ie/tim/take-me-over?key=token-1'
    );
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('leaves the copy slot empty for a revoked link', () => {
    const { container } = render(
      <LibraryAssetShareUrlCell
        iconOnly
        asset={asset}
        share={{ ...share, tokenRevokedAt: '2026-01-01T00:00:00Z' }}
      />
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(container).toHaveTextContent(/^$/);
  });

  it.each([true, false])(
    'shows one plain merch address and copies by storefront access (%s)',
    async openToEveryone => {
      const user = userEvent.setup();
      const write = vi
        .spyOn(navigator.clipboard, 'writeText')
        .mockResolvedValue(undefined);
      const id = '11111111-1111-4111-8111-111111111111';
      const assetId = 'merch-' + id;
      const shareUrl = 'https://jov.ie/finch/merch/' + id;
      render(
        <LibraryAssetShareUrlCell
          asset={{ ...asset, id: assetId, itemKind: 'merch' }}
          share={{
            ...share,
            assetId,
            shareUrl,
            openToEveryone,
            visibility: 'public',
          }}
        />
      );
      expect(screen.getByText('jov.ie/finch/merch/' + id)).toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
      );
      expect(write).toHaveBeenCalledWith(
        shareUrl + (openToEveryone ? '' : '?key=token-1')
      );
    }
  );

  it('shows the share URL without its scheme and copies the full URL', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    // Stands in for the table row's click handler, above the cell.
    const onRowClick = vi.fn();
    document.body.addEventListener('click', onRowClick);
    const { container } = render(
      <LibraryAssetShareUrlCell asset={asset} share={share} />
    );

    expect(screen.getByText('jov.ie/tim/take-me-over')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    );

    expect(writeText).toHaveBeenCalledWith(
      'https://jov.ie/tim/take-me-over?key=token-1'
    );
    expect(onRowClick).not.toHaveBeenCalled();
    document.body.removeEventListener('click', onRowClick);
    const copied = screen.getByRole('button', { name: 'Copied share URL' });
    expect(copied.querySelector('svg')).toHaveClass('text-success');
    expect(copied.querySelector('svg')?.getAttribute('class')).not.toMatch(
      /emerald/
    );
    await expectNoA11yViolations(container);

    await act(async () => {
      vi.advanceTimersByTime(1600);
    });
    expect(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    ).toBeVisible();
  });

  it('copies the smart link of a released release, not its private share page', async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    render(
      <LibraryAssetShareUrlCell
        asset={{
          ...asset,
          status: 'released',
          approvalStatus: 'approved',
          profileVisibility: 'visible',
          releaseDate: '2001-01-01',
          artworkUrl: 'https://example.org/cover',
          providerCount: 1,
          smartLinkPath: '/tim/take-me-over',
        }}
        share={share}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    );

    const copied = String(writeText.mock.calls[0]?.[0]);
    expect(new URL(copied).pathname).toBe('/tim/take-me-over');
    expect(copied).not.toContain('token-1');
  });

  it('keeps the idle copy label when the clipboard write fails', async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValue(new Error('denied'));
    render(<LibraryAssetShareUrlCell asset={asset} share={share} />);

    await user.click(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    );

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: 'Copy share URL for Take Me Over' })
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copied share URL' })).toBe(
      null
    );
  });

  it('shows a dash and a disabled copy button when there is no share', async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    const { container } = render(
      <LibraryAssetShareUrlCell
        asset={{ ...asset, smartLinkPath: '' }}
        share={null}
      />
    );

    expect(screen.getByText('—')).toBeInTheDocument();
    const button = screen.getByRole('button', {
      name: 'Copy share URL for Take Me Over',
    });
    expect(button).toBeDisabled();
    expect(button).toHaveClass('opacity-40');
    await user.click(button);
    expect(writeText).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('truncates a long URL and stays axe-clean right to left', async () => {
    const longUrl = `https://jov.ie/tim/${'midnight-drive-extended-'.repeat(6)}token`;
    const { container } = render(
      <div dir='rtl' lang='ar' className='w-48'>
        <LibraryAssetShareUrlCell
          asset={{
            ...asset,
            smartLinkPath: new URL(longUrl).pathname,
            title: 'منتصف الليل',
          }}
          share={{ ...share, shareUrl: longUrl }}
        />
      </div>
    );

    const text = screen.getByText(longUrl.replace('https://', ''));
    expect(text).toHaveClass('truncate');
    expect(
      screen.getByRole('button', { name: 'Copy share URL for منتصف الليل' })
    ).toBeEnabled();
    await expectNoA11yViolations(container);
  });
});
