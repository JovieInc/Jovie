import { describe, expect, it, vi } from 'vitest';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { buildShareAction } from '@/app/app/(shell)/library/library-share-action';
import { LIBRARY_TAKE_ID_PREFIX } from '@/app/app/(shell)/library/library-take-assets';

function buildAsset(
  overrides: Partial<LibraryReleaseAsset> = {}
): LibraryReleaseAsset {
  return {
    id: 'release-1',
    title: 'Take Me Over',
    artist: 'Tim White',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    previewUrl: 'https://cdn.example.com/preview.mp3',
    videoUrl: 'https://cdn.example.com/canvas.mp4',
    waveformSeed: 17,
    smartLinkPath: '/tim/take-me-over',
    releaseDate: '2026-04-28T00:00:00.000Z',
    releaseType: 'single',
    status: 'released',
    approvalStatus: 'draft',
    profileVisibility: 'visible',
    lifecycleStatus: 'active',
    trackCount: 1,
    providerCount: 0,
    providers: [],
    hasLyrics: false,
    hasArtwork: true,
    hasVideoLinks: true,
    assetKinds: ['artwork', 'preview', 'video'],
    genres: [],
    spotifyPopularity: null,
    targetPlaylistCount: 0,
    isExplicit: false,
    label: null,
    upc: '198391373428',
    primaryIsrc: 'US-ABC-26-00001',
    distributor: null,
    totalDurationMs: null,
    share: {
      assetId: 'release-1',
      visibility: 'private',
      shareSlug: 'take-me-over',
      accessToken: 'token-1',
      shareUrl: 'https://jov.ie/share/release-1',
      tokenRevokedAt: null,
    },
    ...overrides,
  };
}

describe('library share action', () => {
  it('shares only the assets a released release actually has', () => {
    const share = buildShareAction({ asset: buildAsset(), copyText: vi.fn() });

    expect(share?.children?.map(action => action.label)).toEqual([
      'Smart Link',
      'Album Art',
      'Video',
    ]);
  });

  it('copies a tracked smart link from channel then placement', async () => {
    const copyText = vi.fn();
    const smartLink = buildShareAction({
      asset: buildAsset(),
      copyText,
    })?.children?.find(action => action.id === 'share:smart_link');

    expect(smartLink?.children?.[0]).toMatchObject({
      id: 'share:smart_link:copy',
      label: 'Copy Link',
    });
    const tiktok = smartLink?.children?.find(
      action => action.id === 'share:smart_link:platform:tiktok'
    );
    expect(tiktok?.label).toBe('TikTok');
    const story = smartLink?.children
      ?.find(action => action.id === 'share:smart_link:platform:instagram')
      ?.children?.find(action => action.label === 'Story');

    await story?.onExecute?.();

    const [url, label] = copyText.mock.calls.at(-1) ?? [];
    const copied = new URL(url);
    expect(copied.pathname).toBe('/tim/take-me-over');
    expect(Object.fromEntries(copied.searchParams)).toEqual({
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'take-me-over',
      utm_content: 'story',
    });
    expect(label).toBe('Smart Link for Instagram Story');
    expect(tiktok?.children?.map(action => action.label)).toEqual(
      expect.arrayContaining(['Bio', 'Post'])
    );
  });

  it('copies files as is and never tags a private link', async () => {
    const copyText = vi.fn();
    const share = buildShareAction({ asset: buildAsset(), copyText });
    const art = share?.children?.find(action => action.id === 'share:artwork');
    const privateLink = share?.children?.find(
      action => action.id === 'share:share_page'
    );

    expect(art?.children).toBeUndefined();
    expect(privateLink).toBeUndefined();
    await art?.onExecute?.();
    await share?.children
      ?.find(action => action.id === 'share:smart_link')
      ?.children?.[0]?.onExecute?.();
    expect(copyText).toHaveBeenCalledWith(
      'https://cdn.example.com/artwork.jpg',
      'Album Art'
    );
    expect(copyText).toHaveBeenCalledWith(
      'https://jov.ie/tim/take-me-over?key=token-1',
      'Smart Link'
    );
  });

  it('offers one smart link before release or for intentionally hidden work', () => {
    for (const asset of [
      buildAsset({ status: 'scheduled' }),
      buildAsset({ profileVisibility: 'hidden' }),
    ]) {
      const labels = buildShareAction({
        asset,
        copyText: vi.fn(),
      })?.children?.map(action => action.label);
      expect(labels).toEqual(['Smart Link', 'Album Art', 'Video']);
    }
  });

  it('offers no Share menu for a private studio take', () => {
    expect(
      buildShareAction({
        asset: buildAsset({ id: `${LIBRARY_TAKE_ID_PREFIX}take-1` }),
        copyText: vi.fn(),
      })
    ).toBeNull();
  });
});
