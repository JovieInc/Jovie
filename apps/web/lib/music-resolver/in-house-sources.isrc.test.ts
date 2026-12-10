import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/** trackByIsrc identity and playability (JOV-16519 smart link eval). */
const mocks = vi.hoisted(() => ({
  lookupAppleMusicByIsrc: vi.fn(),
  lookupDeezerByIsrc: vi.fn(),
  lookupSpotifyByIsrc: vi.fn(),
}));

vi.mock('@/lib/discography/provider-links', () => mocks);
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

  it('preserves Deezer version text even when Apple returns a different title for the ISRC', async () => {
    mocks.lookupAppleMusicByIsrc.mockResolvedValue({
      url: 'https://music.apple.com/us/song/deezer-song/1',
      trackName: 'Deezer Song',
      artistName: 'Deezer Artist',
    });
    mocks.lookupDeezerByIsrc.mockResolvedValue(
      deezerRow({ title: 'Deezer Song (Live)' })
    );
    const result = await createDefaultInHouseSources().trackByIsrc(
      'USABC1234567',
      'US'
    );
    expect(result.find(track => track.provider === 'deezer')?.title).toBe(
      'Deezer Song (Live)'
    );
  });
});
