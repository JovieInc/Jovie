import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseSmartLinkAnalytics } from './ReleaseSmartLinkAnalytics';
import type { Release, ReleaseSidebarAnalytics } from './types';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/components/feedback', () => ({ toast: toastMock }));

vi.mock('@/lib/library/asset-share/client-mutations', () => ({
  requestLibraryAssetShareMutation: vi.fn(async () => ({
    assetId: 'release-1',
    openToEveryone: true,
  })),
}));

const release: Release = {
  profileId: 'profile-ivo',
  id: 'release-1',
  title: 'Night Ferry',
  artistNames: ['Ivo Lindqvist'],
  status: 'released',
  isPublicLink: true,
  slug: 'night-ferry',
  smartLinkPath: '/artist/night-ferry',
  providers: [],
  releaseType: 'ep',
  isExplicit: false,
  totalTracks: 4,
  totalDiscs: 1,
};

const ready: ReleaseSidebarAnalytics = {
  totalClicks: 1842,
  last7DaysClicks: 126,
  lastClickAt: '2026-08-20T15:04:00.000Z',
  providerClicks: [{ provider: 'spotify', clicks: 940 }],
};

const smartLinkUrl = `${BASE_URL}${release.smartLinkPath}`;

afterEach(() => {
  vi.unstubAllGlobals();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

describe('ReleaseSmartLinkAnalytics certificate', () => {
  it('shows clicks and copies the smart link, axe-clean', async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    const { container } = render(
      <ReleaseSmartLinkAnalytics release={release} analyticsOverride={ready} />
    );

    const card = screen.getByTestId('release-smart-link-analytics');
    expect(card).toHaveTextContent('Clicks This Week');
    expect(card).toHaveTextContent('Top Source');
    expect(card).toHaveTextContent('Spotify');
    await expectNoA11yViolations(container);

    const control = screen.getByTestId('release-smart-link-control');
    await user.click(
      within(control).getByRole('button', { name: 'Copy smart link' })
    );
    expect(writeText).toHaveBeenCalledWith(smartLinkUrl);
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith('Smart link copied')
    );
    writeText.mockRestore();
  });

  it('copies a private address only to the clipboard and hides tracking', async () => {
    const { requestLibraryAssetShareMutation } = await import(
      '@/lib/library/asset-share/client-mutations'
    );
    const user = userEvent.setup();
    const key = 'invented-test-value';
    vi.mocked(requestLibraryAssetShareMutation).mockResolvedValueOnce({
      assetId: release.id,
      openToEveryone: false,
      accessToken: key,
    } as Awaited<ReturnType<typeof requestLibraryAssetShareMutation>>);
    const { container } = render(
      <ReleaseSmartLinkAnalytics
        release={{ ...release, isPublicLink: false }}
        analyticsOverride={ready}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Share Smart Link' })
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy smart link' }));
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(
        smartLinkUrl + '?key=' + key
      )
    );
    expect(container.innerHTML).not.toContain(key);
    expect(container.innerHTML).not.toContain('?key=');
  });

  it('opens the smart link in a new tab', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    render(
      <ReleaseSmartLinkAnalytics release={release} analyticsOverride={ready} />
    );

    await user.click(screen.getByRole('button', { name: 'Open link' }));
    expect(open).toHaveBeenCalledWith(
      smartLinkUrl,
      '_blank',
      'noopener,noreferrer'
    );
  });

  it('loads analytics for the release and shows the empty prompt with no clicks', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            totalClicks: 0,
            last7DaysClicks: 0,
            lastClickAt: null,
            providerClicks: [],
          }),
          { status: 200 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ReleaseSmartLinkAnalytics release={release} />
    );

    expect(
      await screen.findByText(/No clicks yet\. Share your smart link/)
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/dashboard/releases/release-1/analytics',
      expect.objectContaining({ credentials: 'include' })
    );
    await expectNoA11yViolations(container);
  });

  it('says analytics are unavailable when the request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 }))
    );
    const { container } = render(
      <ReleaseSmartLinkAnalytics release={release} />
    );

    expect(
      await screen.findByText('Analytics unavailable')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('holds the loading frame while the request is pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined))
    );
    const { container } = render(
      <ReleaseSmartLinkAnalytics release={release} />
    );

    expect(screen.queryByText('Analytics unavailable')).toBeNull();
    expect(screen.queryByText(/No clicks yet/)).toBeNull();
    expect(
      screen.getByTestId('release-smart-link-analytics')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
