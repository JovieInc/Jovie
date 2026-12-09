import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/** trackByIsrc identity and playability (JOV-16519 smart link eval). */
const mocks = vi.hoisted(() => ({
  lookupAppleMusicByIsrc: vi.fn(),
  lookupDeezerByIsrc: vi.fn(),
  lookupSpotifyByIsrc: vi.fn(),
}));

vi.mock('@/lib/discography/provider-links', () => {
  const asOutcome = async (value: unknown) => {
    const resolved = await value;
    return resolved
      ? { status: 'ok', value: resolved }
      : { status: 'not_found' };
  };
  return {
    ...mocks,
    lookupAppleMusicByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupAppleMusicByIsrc(isrc, options)),
    lookupDeezerByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupDeezerByIsrc(isrc, options)),
    lookupSpotifyByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupSpotifyByIsrc(isrc, options)),
  };
});
vi.mock('@/lib/spotify/client', () => ({
  isSpotifyAvailable: () => true,
  spotifyClient: { requestJson: vi.fn() },
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  getMusicBrainzArtist: vi.fn(),
  lookupMusicBrainzRecordingUrlRels: vi.fn(),
  lookupMusicBrainzReleaseByBarcode: vi.fn(),
  matchMusicBrainzArtistByName: vi.fn(),
  lookupMusicBrainzArtistsByUrl: vi.fn(),
}));

import { createDefaultInHouseSources } from './in-house-sources';
import { resetProviderCachesForTests } from './provider-read';

const SPOTIFY_ID = '4Z8W4fKeB5YxbusRsdQVPb';
const deezerRow = (extra: Record<string, unknown>) => ({
  url: 'https://www.deezer.com/track/2',
  trackId: '2',
  albumUrl: null,
  albumId: null,
  previewUrl: null,
  title: 'Deezer Song',
  artistName: 'Deezer Artist',
  ...extra,
});

describe('trackByIsrc', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetProviderCachesForTests();

    mocks.lookupAppleMusicByIsrc.mockResolvedValue(null);
    mocks.lookupSpotifyByIsrc.mockResolvedValue({
      url: `https://open.spotify.com/track/${SPOTIFY_ID}`,
      trackId: SPOTIFY_ID,
      previewUrl: null,
    });
  });

  it('keeps Deezer names when Apple has no row for the ISRC', async () => {
    mocks.lookupDeezerByIsrc.mockResolvedValue(deezerRow({}));

    const result = await createDefaultInHouseSources().trackByIsrc(
      'USABC1234567',
      'US'
    );

    expect(result).toEqual([
      expect.objectContaining({
        provider: 'deezer',
        title: 'Deezer Song',
        artist: 'Deezer Artist',
        provenance: 'deezer_isrc',
      }),
      expect.objectContaining({
        provider: 'spotify',
        title: 'Deezer Song',
        artist: 'Deezer Artist',
        provenance: 'spotify_isrc',
      }),
    ]);
  });

  it('drops a Deezer ISRC match that is not playable here', async () => {
    mocks.lookupDeezerByIsrc.mockResolvedValue(deezerRow({ readable: false }));

    const result = await createDefaultInHouseSources().trackByIsrc(
      'USABC1234567',
      'US'
    );

    expect(result.map(track => track.provider)).toEqual(['spotify']);
  });
  it('fans an ISRC out to Apple Music, Deezer, and Spotify', async () => {
    mocks.lookupAppleMusicByIsrc.mockResolvedValue({
      url: 'http://itunes.apple.com/us/album/example/1?uo=4',
      trackId: '1',
      previewUrl: null,
      trackName: 'Example Song',
      artistName: 'Example Artist',
    });
    mocks.lookupDeezerByIsrc.mockResolvedValue({
      url: 'https://www.deezer.com/track/2',
      trackId: '2',
      albumUrl: null,
      albumId: null,
      previewUrl: null,
    });
    mocks.lookupSpotifyByIsrc.mockResolvedValue({
      url: `https://open.spotify.com/track/${SPOTIFY_ID}`,
      trackId: SPOTIFY_ID,
      previewUrl: null,
    });

    const result = await createDefaultInHouseSources().trackByIsrc(
      'us-abc-12-34567',
      'GB'
    );

    expect(result).toEqual([
      expect.objectContaining({
        provider: 'apple_music',
        title: 'Example Song',
        artist: 'Example Artist',
        isrc: 'us-abc-12-34567',
        url: 'https://music.apple.com/us/album/example/1',
      }),
      expect.objectContaining({ provider: 'deezer' }),
      expect.objectContaining({ provider: 'spotify' }),
    ]);
    // The resolver now forwards its abort signal and health ledger too.
    expect(mocks.lookupAppleMusicByIsrc).toHaveBeenCalledWith(
      'us-abc-12-34567',
      expect.objectContaining({ storefront: 'gb' })
    );
    expect(mocks.lookupSpotifyByIsrc).toHaveBeenCalledWith(
      'us-abc-12-34567',
      expect.objectContaining({ market: 'GB' })
    );
  });
});
