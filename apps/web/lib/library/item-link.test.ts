import { expect, it } from 'vitest';
import { BASE_URL } from '@/constants/app';
import { appendUTMParamsToUrl, buildUTMUrl } from '@/lib/utm/build-url';
import { buildLibraryAssetShareUrl } from './asset-share';
import { releaseItemLink, releaseLinkBlocker } from './item-link';
import {
  resolvePrimaryShareTarget,
  resolveShareTargets,
} from './share-targets';

const share = {
  assetId: 'song',
  accessToken: 'fixture-key',
  visibility: 'private' as const,
  shareUrl: '/p/legacy',
  shareSlug: 'song',
  tokenRevokedAt: null,
};
const song = {
  id: 'song',
  itemKind: 'release' as const,
  status: 'released' as const,
  smartLinkPath: '/artist/song',
  profileVisibility: 'visible' as const,
  approvalStatus: 'approved' as const,
  artworkUrl: 'https://example.org/cover',
  providerCount: 1,
  releaseDate: '2001-01-01',
  videoUrl: null,
  share,
};
it.each([
  ['released', {}, false],
  ['draft', { status: 'draft' }, true],
  ['scheduled', { status: 'scheduled', releaseDate: '2999-01-01' }, true],
  ['hidden', { profileVisibility: 'hidden' }, true],
  ['approval', { approvalStatus: 'needs_review' }, true],
  ['cover', { artworkUrl: null }, true],
  ['provider', { providerCount: 0 }, true],
  ['date', { releaseDate: null }, true],
  ['reveal', { releaseDate: '2999-01-01', revealDate: '2000-01-01' }, false],
] as const)(
  '%s uses one link and preserves publication requirements',
  (_, changes, keyed) => {
    const asset = { ...song, ...changes };
    const plain = BASE_URL + '/artist/song';
    expect(resolvePrimaryShareTarget(asset)?.url).toBe(
      plain + (keyed ? '?key=fixture-key' : '')
    );
    expect(
      resolveShareTargets(asset)
        .filter(t => t.trackable)
        .map(t => t.url)
    ).toEqual([plain]);
    expect(resolveShareTargets(asset).some(t => t.kind === 'share_page')).toBe(
      false
    );
  }
);
it.each(['public', 'private'] as const)(
  'never builds a legacy route for %s releases',
  visibility => {
    expect(
      buildLibraryAssetShareUrl({
        ...share,
        visibility,
        itemKind: 'release',
        artistHandle: 'artist',
        smartLinkPath: song.smartLinkPath,
      })
    ).toBe(BASE_URL + song.smartLinkPath);
  }
);

it.each([
  [{ artworkUrl: null }, 'Add a cover'],
  [{ approvalStatus: 'draft' }, 'Needs approval'],
  [{ providerCount: 0 }, 'Add a streaming link'],
  [{ releaseDate: null }, 'Set a release date'],
  [{ status: 'draft' }, 'Publish the draft first'],
] as const)(
  'names the blocker for a visible release %o',
  (overrides, message) => {
    const asset = { ...song, ...overrides };
    expect(releaseLinkBlocker(asset)).toBe(message);
    expect(releaseItemLink({ ...asset, share: null })?.copy).toBeNull();
  }
);
it('visibility never changes the address and reset replaces only the key', () => {
  const hidden = { ...song, profileVisibility: 'hidden' as const };
  const reset = releaseItemLink({
    ...hidden,
    share: { ...share, accessToken: 'replacement' },
  });
  expect(releaseItemLink(song)?.plain).toBe(reset?.plain);
  expect(reset?.copy).toBe(BASE_URL + '/artist/song?key=replacement');
  expect(
    releaseItemLink({
      ...hidden,
      share: { ...share, tokenRevokedAt: '2026-01-01' },
    })?.copy
  ).toBeNull();
});
it('keeps credentials out of campaign and streaming destinations', () => {
  const url = 'https://jov.ie/artist/song?key=private';
  expect(
    buildUTMUrl({ url, params: { utm_source: 'post', utm_medium: 'social' } })
      .url
  ).toBe('https://jov.ie/artist/song?utm_source=post&utm_medium=social');
  expect(
    appendUTMParamsToUrl('https://open.spotify.com/track/example?key=private', {
      utm_source: 'post',
    })
  ).toBe('https://open.spotify.com/track/example?utm_source=post');
});

it.each(['video', 'image', 'audio'] as const)(
  'offers no page for a %s even with an old share record',
  itemKind => {
    for (const visibility of ['public', 'private'] as const) {
      const asset = {
        ...song,
        itemKind,
        share: { ...share, visibility },
        videoUrl: itemKind === 'video' ? 'https://example.org/video' : null,
      };
      expect(
        buildLibraryAssetShareUrl({
          ...asset.share,
          artistHandle: 'artist',
          itemKind,
        })
      ).toBe('');
      expect(resolvePrimaryShareTarget(asset)).toBeNull();
      expect(
        resolveShareTargets(asset).map(t => [t.kind, t.url, t.trackable])
      ).toEqual([
        ['artwork', song.artworkUrl, false],
        ...(asset.videoUrl ? [['video', asset.videoUrl, false]] : []),
      ]);
    }
  }
);
