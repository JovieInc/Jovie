import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { toast } from '@/components/feedback';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryAssetSharePanel } from './LibraryAssetSharePanel';

vi.mock('@/components/feedback', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const asset = {
  id: 'release-1',
  smartLinkPath: '/tim/take-me-over',
  profileVisibility: 'hidden',
  title: 'Take Me Over',
} as LibraryReleaseAsset;

const privateShare = {
  assetId: asset.id,
  visibility: 'private',
  shareSlug: 'take-me-over',
  accessToken: 'token-1',
  shareUrl: 'https://jov.ie/p/token-1',
  tokenRevokedAt: null,
} satisfies LibraryAssetShareViewModel;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('LibraryAssetSharePanel certificate', () => {
  it('explains missing profile context without offering an empty copy action', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId={null}
        artistHandle={null}
        disabled={false}
        initialShare={null}
        onShareChange={vi.fn()}
      />
    );

    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('Select a profile to share');
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('shows a retryable failure without claiming it is still generating', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const onShareChange = vi.fn();
    const { container } = render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={null}
        onShareChange={onShareChange}
      />
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Unable to load share link right now'
      )
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onShareChange).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('Could not load link');
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Retry Share Link' })
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps pending links inert and recovers through the visible retry action', async () => {
    const user = userEvent.setup();
    let finishFirstRequest!: (response: Response) => void;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            finishFirstRequest = resolve;
          })
      )
      .mockResolvedValueOnce(Response.json({ share: privateShare }));
    vi.stubGlobal('fetch', fetchMock);
    const onShareChange = vi.fn();
    render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={null}
        onShareChange={onShareChange}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Generating link...');
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Retry Share Link' })
    ).toBeNull();

    finishFirstRequest(new Response(null, { status: 503 }));
    const retry = await screen.findByRole('button', {
      name: 'Retry Share Link',
    });
    await user.click(retry);

    await waitFor(() => {
      expect(
        screen.getByTestId('library-asset-share-url-release-1')
      ).toHaveTextContent('jov.ie/tim/take-me-over');
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onShareChange).toHaveBeenCalledExactlyOnceWith(
      asset.id,
      privateShare
    );
    expect(
      screen.queryByRole('button', { name: 'Retry Share Link' })
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy link' })).toHaveFocus();
  });

  it('allows copying a stored link without offering mutations when profile context is missing', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onShareChange = vi.fn();
    const onSharePrivately = vi.fn();
    const { container } = render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId={null}
        artistHandle='tim'
        disabled={false}
        initialShare={privateShare}
        onShareChange={onShareChange}
        onSharePrivately={onSharePrivately}
      />
    );

    expect(
      screen.queryByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    ).toBeNull();
    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('jov.ie/tim/take-me-over');
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copied' })).toBeVisible()
    );
    expect(await navigator.clipboard.readText()).toBe(
      'https://jov.ie/tim/take-me-over?key=token-1'
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onShareChange).not.toHaveBeenCalled();
    expect(onSharePrivately).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('toasts when changing visibility fails', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 500 }))
    );
    const onShareChange = vi.fn();
    render(
      <LibraryAssetSharePanel
        asset={{ ...asset, itemKind: 'merch' }}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={privateShare}
        onShareChange={onShareChange}
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    );
    await user.click(
      screen.getByRole('menuitem', { name: 'Switch to Public Link' })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Unable to change share visibility right now'
      )
    );
    expect(onShareChange).not.toHaveBeenCalled();
  });

  it('keeps a long title and URL, and an Arabic title, axe-clean', async () => {
    const longTitle =
      'Take Me Over (Extended Sunrise Mix featuring the Whole Band, Live from the Rooftop)';
    const { container, rerender } = render(
      <LibraryAssetSharePanel
        asset={{
          ...asset,
          smartLinkPath: '/tim/extended-sunrise-mix',
          title: longTitle,
        }}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={{
          ...privateShare,
          shareUrl: 'https://jov.ie/p/token-1-for-the-extended-sunrise-mix',
        }}
        onShareChange={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', {
        name: `Share link actions for ${longTitle}`,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('jov.ie/tim/extended-sunrise-mix');
    await expectNoA11yViolations(container);

    rerender(
      <div dir='rtl' lang='ar'>
        <LibraryAssetSharePanel
          asset={{ ...asset, title: 'خذني' }}
          profileId='profile-1'
          artistHandle='tim'
          disabled={false}
          initialShare={privateShare}
          onShareChange={vi.fn()}
        />
      </div>
    );
    expect(
      screen.getByRole('button', { name: 'Share link actions for خذني' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

it.each(['image', 'video', 'audio'] as const)(
  'never creates or offers a page for %s',
  itemKind => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const initialShare of [privateShare, null]) {
      const { container, unmount } = render(
        <LibraryAssetSharePanel
          asset={{ ...asset, itemKind }}
          profileId='profile'
          artistHandle='artist'
          disabled={false}
          initialShare={initialShare}
          onShareChange={vi.fn()}
        />
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  }
);
