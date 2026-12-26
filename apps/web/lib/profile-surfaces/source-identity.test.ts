import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  spotify: vi.fn(),
  apple: vi.fn(),
  deezer: vi.fn(),
  fetch: vi.fn(),
  available: vi.fn(() => true),
  images: vi.fn(() => ({ large: 'https://i.scdn.co/image/source.jpg' })),
}));
vi.mock('@/lib/ingestion/strategies/soundcloud/config', () => ({
  SOUNDCLOUD_CLIENT_ID: 'fixture',
  SOUNDCLOUD_API_BASE: 'https://api-v2.soundcloud.com',
  SOUNDCLOUD_FETCH_CONFIG: { timeoutMs: 4000, userAgent: 'fixture' },
}));
vi.mock('@/lib/dsp-enrichment/providers', () => ({
  getSpotifyArtistProfile: mocks.spotify,
  getAppleMusicArtist: mocks.apple,
  getDeezerArtist: mocks.deezer,
  isSpotifyAvailable: mocks.available,
  isAppleMusicAvailable: mocks.available,
  isDeezerAvailable: mocks.available,
  extractSpotifyImageUrls: mocks.images,
  extractAppleMusicImageUrls: mocks.images,
  extractDeezerImageUrls: mocks.images,
}));
vi.mock('@/lib/ingestion/strategies/base', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/ingestion/strategies/base')>()),
  fetchDocument: mocks.fetch,
}));

import { readSourceIdentity } from './source-identity';

describe('readSourceIdentity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    mocks.available.mockReturnValue(true);
    mocks.images.mockReturnValue({
      large: 'https://i.scdn.co/image/source.jpg',
    });
  });
  it.each([
    'https://instagram.com/vale.example',
    'https://tiktok.com/@vale.example',
    'https://127.0.0.1/admin',
    'https://unlisted.example/profile',
    'http://tidal.com/artist/1',
    'https://tidal.com:8443/artist/1',
    (() => {
      const url = new URL('https://tidal.com/artist/1');
      url.username = 'fixture';
      url.password = 'fixture';
      return url.toString();
    })(),
    'bad',
  ])('never fetches blocked or arbitrary source %s', async url => {
    expect((await readSourceIdentity(url)).status).not.toBe('available');
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.spotify).not.toHaveBeenCalled();
  });
  it('reads the exact Spotify artist ID and reports observed photo without claiming ownership', async () => {
    mocks.spotify.mockResolvedValue({
      name: 'Different Source Name',
      images: [],
    });
    const result = await readSourceIdentity(
      'https://open.spotify.com/artist/abc'
    );
    expect(mocks.spotify).toHaveBeenCalledWith('abc');
    expect(result).toMatchObject({
      status: 'available',
      displayName: 'Different Source Name',
      photo: { kind: 'profile', source: 'connector', verified: false },
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it('reads an exact SoundCloud user avatar before HTML', async () => {
    const avatar = 'https://i1.sndcdn.com/avatars-vale-large.jpg';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json({
        kind: 'user',
        permalink: 'vale-example',
        avatar_url: avatar,
      })
    );
    expect(
      (await readSourceIdentity('https://soundcloud.com/vale-example')).photo
    ).toMatchObject({ kind: 'profile', url: avatar });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ['https://music.apple.com/us/artist/vale-example/123', 'apple'],
    ['https://music.apple.com/ca/artist/vale-example/123', 'apple'],
    ['https://www.deezer.com/en/artist/123', 'deezer'],
  ])('uses the exact provider source %s', async (url, provider) => {
    mocks.apple.mockResolvedValue({
      attributes: { name: 'Source Name', artwork: {} },
    });
    mocks.deezer.mockResolvedValue({ name: 'Source Name' });
    expect((await readSourceIdentity(url)).displayName).toBe('Source Name');
    if (provider === 'apple') {
      expect(mocks.apple).toHaveBeenCalledWith('123', {
        storefront: new URL(url).pathname.split('/')[1],
      });
    } else {
      expect(mocks.deezer).toHaveBeenCalledWith('123');
    }
  });
  it.each([
    'https://music.apple.com/artist/123',
    'https://music.apple.com/gb/artist/123',
  ])('reads slugless Apple artist %s', async url => {
    mocks.apple.mockResolvedValue({
      attributes: { name: 'Vale Orchard', artwork: {} },
    });
    expect((await readSourceIdentity(url)).photo.kind).toBe('profile');
    expect(mocks.apple).toHaveBeenCalledWith('123', {
      storefront: url.includes('/gb/') ? 'gb' : undefined,
    });
  });

  it.each([
    'https://youtube.com/@vale-example',
    'https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv',
  ])('uses channel snippet photos without social HTML for %s', async url => {
    const image = 'https://yt3.ggpht.com/example';
    vi.stubEnv('YOUTUBE_DATA_API_KEY', 'fixture');
    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json({
        items: [
          {
            id: 'UCabcdefghijklmnopqrstuv',
            snippet: {
              title: 'Vale Orchard',
              thumbnails: { high: { url: image } },
            },
            contentDetails: { relatedPlaylists: { uploads: 'example' } },
          },
        ],
      })
    );
    expect((await readSourceIdentity(url)).photo).toMatchObject({
      url: image,
      kind: 'profile',
      verified: false,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it('does not report empty public-page metadata as available', async () => {
    mocks.fetch.mockResolvedValue({ html: '<html><body></body></html>' });
    expect(
      (await readSourceIdentity('https://tidal.com/artist/123')).status
    ).toBe('unavailable');
  });
  it.each([
    [
      'https://soundcloud.com/artist',
      'https://soundcloud.com/artist',
      'https://i1.sndcdn.com/avatars-profile-t500x500.jpg',
    ],
    [
      'https://www.deezer.com/artist/123',
      'https://www.deezer.com/us/artist/123',
      'https://cdn-images.dzcdn.net/images/artist/abcdef/500x500.jpg',
    ],
  ])(
    'recognizes the bound avatar namespace for %s',
    async (url, canonical, image) => {
      mocks.available.mockReturnValue(false);
      mocks.fetch.mockResolvedValue({
        html: `<meta property="og:type" content="music.musician"><meta property="og:url" content="${canonical}"><meta property="og:title" content="Source Name"><meta property="og:image" content="${image}">`,
      });
      expect(await readSourceIdentity(url)).toMatchObject({
        displayName: 'Source Name',
        photo: { kind: 'profile', verified: false, url: image },
      });
    }
  );
  it.each([
    [
      'https://soundcloud.com/other',
      'https://i1.sndcdn.com/avatars-profile-t500x500.jpg',
    ],
    [
      'https://soundcloud.com/artist',
      'https://i1.sndcdn.com/artworks-cover-t500x500.jpg',
    ],
  ])(
    'keeps mismatched profile metadata or artwork generic',
    async (canonical, image) => {
      mocks.fetch.mockResolvedValue({
        html: `<meta property="og:type" content="music.musician"><meta property="og:url" content="${canonical}"><meta property="og:title" content="Source Name"><meta property="og:image" content="${image}">`,
      });
      expect(
        (await readSourceIdentity('https://soundcloud.com/artist')).photo.kind
      ).toBe('generic');
    }
  );
  it('keeps square OG profile artwork generic and bounded', async () => {
    mocks.fetch.mockResolvedValue({
      html: '<meta property="og:type" content="profile"><meta property="og:title" content="Vale Orchard"><meta property="og:image" content="https://resources.tidal.com/artwork.jpg">',
    });
    const result = await readSourceIdentity('https://tidal.com/artist/123');
    expect(result).toMatchObject({
      status: 'available',
      displayName: null,
      pageTitle: 'Vale Orchard',
      photo: { kind: 'generic', verified: false },
    });
    expect(mocks.fetch.mock.calls[0][1]).toMatchObject({
      timeoutMs: 4000,
      maxRetries: 0,
    });
  });
  it.each([
    'https://youtube.com/watch?v=example',
    'https://www.youtube.com/channel/UCactual',
    'https://music.youtube.com/channel/UCactual',
    'https://beacons.ai/actual',
    'https://beacons.page/actual',
  ])('rejects retired social identity reads before fetching %s', async url => {
    expect(await readSourceIdentity(url)).toMatchObject({
      status: 'unsupported',
      displayName: null,
      photo: { kind: 'missing', verified: false },
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('reports failures honestly and allows a subsequent request to recover', async () => {
    mocks.fetch
      .mockRejectedValueOnce(new Error('Timeout'))
      .mockResolvedValueOnce({
        html: '<meta property="og:title" content="Source">',
      });
    expect(
      (await readSourceIdentity('https://tidal.com/artist/1')).status
    ).toBe('unavailable');
    expect(
      (await readSourceIdentity('https://tidal.com/artist/1')).status
    ).toBe('available');
  });
  it('does not forward insecure OG images', async () => {
    mocks.fetch.mockResolvedValue({
      html: '<meta property="og:image" content="http://example.com/image.png">',
    });
    expect(
      (await readSourceIdentity('https://tidal.com/artist/1')).photo.kind
    ).toBe('missing');
  });
});
