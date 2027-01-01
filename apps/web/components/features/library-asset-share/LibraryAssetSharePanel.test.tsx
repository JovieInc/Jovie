import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { toast } from '@/components/feedback';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import { LibraryAssetSharePanel } from './LibraryAssetSharePanel';

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useOptionalDashboardData: () => ({
    selectedProfile: { id: 'profile-1', isPublic: true },
  }),
}));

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

describe('LibraryAssetSharePanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([null, privateShare])(
    'hides inactive sharing controls without requesting a link (%s)',
    initialShare => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      render(
        <LibraryAssetSharePanel
          asset={asset}
          profileId='profile-1'
          artistHandle='tim'
          disabled
          onShareChange={vi.fn()}
          initialShare={initialShare}
        />
      );

      expect(screen.queryByTestId('library-asset-share-release-1')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(
      <LibraryAssetSharePanel
        asset={{ ...asset, visitorBlocker }}
        profileId='paper'
        artistHandle='paper-satellites'
        disabled={false}
        onShareChange={vi.fn()}
        initialShare={privateShare}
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
  it('keeps Share Link to URL, Copy, and overflow verbs', async () => {
    const user = userEvent.setup();

    render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={{
          assetId: 'release-1',
          visibility: 'private',
          shareSlug: 'take-me-over',
          accessToken: 'token-1',
          shareUrl: 'https://jov.ie/p/token-1',
          tokenRevokedAt: null,
        }}
        onShareChange={vi.fn()}
      />
    );

    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('jov.ie/tim/take-me-over');
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeVisible();
    expect(screen.queryByText('Public Link')).not.toBeInTheDocument();
    // Canonical copyable-link row: proportional type, not a monospace field.
    expect(screen.getByText('jov.ie/tim/take-me-over').className).not.toContain(
      'font-mono'
    );
    expect(
      screen.queryByRole('button', { name: 'Reset Access' })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    );

    expect(
      screen.queryByRole('menuitem', { name: 'Switch to Public Link' })
    ).toBeNull();
    // The header already opens the page; the link row carries no second Open.
    expect(screen.queryByRole('menuitem', { name: 'Open' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open link' })).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: 'Reset Access' })
    ).toBeInTheDocument();
  });

  it('folds private file sharing into the link row overflow', async () => {
    const user = userEvent.setup();
    const onSharePrivately = vi.fn();

    render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={{
          assetId: 'release-1',
          visibility: 'public',
          shareSlug: 'take-me-over',
          accessToken: 'token-1',
          shareUrl: 'https://jov.ie/p/token-1',
          tokenRevokedAt: null,
        }}
        onShareChange={vi.fn()}
        onSharePrivately={onSharePrivately}
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    );
    await user.click(screen.getByRole('menuitem', { name: 'Share Files' }));
    expect(onSharePrivately).toHaveBeenCalledTimes(1);
  });

  it('reports a missing clipboard without claiming the ready link was copied', async () => {
    vi.stubGlobal('navigator', {});
    render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={privateShare}
        onShareChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Could not copy link')
    );
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled();
    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('jov.ie/tim/take-me-over');
  });

  it('keeps file sharing reachable while link creation is pending', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise<Response>(() => {}))
    );
    const onSharePrivately = vi.fn();
    render(
      <LibraryAssetSharePanel
        asset={asset}
        profileId='profile-1'
        artistHandle='tim'
        disabled={false}
        initialShare={null}
        onShareChange={vi.fn()}
        onSharePrivately={onSharePrivately}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Generating link...');
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    await user.click(
      screen.getByRole('button', {
        name: 'Share link actions for Take Me Over',
      })
    );
    expect(
      screen.queryByRole('menuitem', { name: 'Switch to Public Link' })
    ).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Reset Access' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Share Files' }));
    expect(onSharePrivately).toHaveBeenCalledOnce();
  });

  it('generates a missing link and publishes the returned share', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ share: privateShare }));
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

    await waitFor(() => {
      expect(
        screen.getByTestId('library-asset-share-url-release-1')
      ).toHaveTextContent('jov.ie/tim/take-me-over');
    });
    expect(onShareChange).toHaveBeenCalledWith(asset.id, privateShare);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/library/asset-share',
      expect.objectContaining({ method: 'POST' })
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      profileId: 'profile-1',
      assetId: asset.id,
    });
  });

  it.each([
    {
      action: 'Switch to Public Link',
      endpoint: '/api/library/asset-share',
      method: 'PATCH',
      nextShare: {
        ...privateShare,
        visibility: 'public',
        shareUrl: 'https://jov.ie/a/tim/take-me-over',
      } satisfies LibraryAssetShareViewModel,
    },
    {
      action: 'Reset Access',
      endpoint: '/api/library/asset-share/revoke',
      method: 'POST',
      nextShare: {
        ...privateShare,
        accessToken: 'token-2',
        shareUrl: 'https://jov.ie/p/token-2',
      },
    },
  ])(
    'applies the server result for $action',
    async ({ action, endpoint, method, nextShare }) => {
      const user = userEvent.setup();
      const fetchMock = vi
        .fn()
        .mockResolvedValue(Response.json({ share: nextShare }));
      vi.stubGlobal('fetch', fetchMock);
      const onShareChange = vi.fn();

      render(
        <LibraryAssetSharePanel
          asset={method === 'PATCH' ? { ...asset, itemKind: 'merch' } : asset}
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
      await user.click(await screen.findByRole('menuitem', { name: action }));
      if (action === 'Reset Access') {
        expect(await screen.findByText('Reset Access?')).toBeVisible();
        expect(fetchMock).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Reset Access' }));
      }

      await waitFor(() => {
        expect(
          screen.getByTestId('library-asset-share-url-release-1')
        ).toHaveTextContent(
          method === 'PATCH'
            ? nextShare.shareUrl.replace('https://', '')
            : 'jov.ie/tim/take-me-over'
        );
      });
      expect(onShareChange).toHaveBeenCalledExactlyOnceWith(
        asset.id,
        nextShare
      );
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        endpoint,
        expect.objectContaining({ method })
      );
      if (method === 'PATCH') {
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
          visibility: 'public',
        });
      }
    }
  );

  it('preserves the private link when the visibility mutation fails', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 503 }))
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
      await screen.findByRole('menuitem', { name: 'Switch to Public Link' })
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        'Unable to change share visibility right now'
      );
    });
    expect(
      screen.getByTestId('library-asset-share-url-release-1')
    ).toHaveTextContent('jov.ie/p/token-1');
    expect(onShareChange).not.toHaveBeenCalled();
  });
});

it.each([
  [{}, 'Anyone can open it.'],
  [{ profileId: 'profile-1' }, "Anyone can open it. It's on your profile."],
  [{ profileId: 'other' }, 'Anyone can open it.'],
  [
    {
      profileId: 'profile-1',
      status: 'scheduled',
      releaseDate: '2999-01-22',
      revealDate: '2000-01-22',
    },
    'Anyone can open it.',
  ],
  [{ profileVisibility: 'hidden' }, 'Only people you send it to can open it.'],
  [
    { status: 'scheduled', releaseDate: '2999-01-22' },
    'Opens to everyone on January 22.',
  ],
  [
    {
      status: 'scheduled',
      releaseDate: '2999-01-22',
      revealDate: '2999-01-10',
    },
    'Opens to everyone on January 10.',
  ],
  [{ approvalStatus: 'draft' }, 'Approve the release to open it.'],
  [{ providerCount: 0 }, 'Add a streaming link to open it.'],
  [{ artworkUrl: null }, 'Add a cover to open it.'],
  [{ releaseDate: null }, 'Set a release date to open it.'],
  [{ status: 'draft' }, 'Publish the draft to open it.'],
  [
    { lifecycleStatus: 'archived' },
    'Restore the release to allow public access.',
  ],
] satisfies [Partial<LibraryReleaseAsset>, string][])(
  'keeps one visible address for %o and explains access',
  async (overrides, description) => {
    const user = userEvent.setup();
    render(
      <LibraryAssetSharePanel
        asset={{
          ...asset,
          profileVisibility: 'visible',
          status: 'released',
          approvalStatus: 'approved',
          releaseDate: '2001-01-22',
          artworkUrl: 'https://example.com/art',
          providerCount: 1,
          ...overrides,
        }}
        profileId='profile-1'
        artistHandle='artist'
        disabled={false}
        initialShare={privateShare}
        onShareChange={vi.fn()}
        access={{ disabled: false, onValueChange: vi.fn() }}
      />
    );
    expect(screen.getByText(description)).toBeVisible();
    if (
      'lifecycleStatus' in overrides &&
      overrides.lifecycleStatus === 'archived'
    ) {
      expect(screen.getByRole('radio', { name: 'Public' })).toBeDisabled();
    }
    const field = screen.getByTestId('library-asset-share-url-release-1');
    expect(field).toHaveTextContent('jov.ie/tim/take-me-over');
    expect(field).not.toHaveTextContent('token-1');
    await user.click(screen.getByRole('button', { name: /copy link/i }));
    const url = new URL(await navigator.clipboard.readText());
    expect(url.pathname).toBe(asset.smartLinkPath);
    expect(url.searchParams.get('key')).toBe(
      description.startsWith('Anyone can open it.')
        ? null
        : privateShare.accessToken
    );
  }
);
