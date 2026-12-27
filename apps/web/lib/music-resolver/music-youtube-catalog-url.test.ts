import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  getMusicBrainzArtist: vi.fn(),
  isSpotifyAvailable: vi.fn(),
  lookupAppleMusicByIsrc: vi.fn(),
  lookupDeezerByIsrc: vi.fn(),
  lookupMusicBrainzRecordingUrlRels: vi.fn(),
  lookupMusicBrainzReleaseByBarcode: vi.fn(),
  lookupSpotifyByIsrc: vi.fn(),
  matchMusicBrainzArtistByName: vi.fn(),
  lookupMusicBrainzArtistsByUrl: vi.fn(),
  lookupMusicBrainzRecordingsByUrl: vi.fn(),
  spotifyRequestJson: vi.fn(),
}));

vi.mock('@/lib/discography/provider-links', () => {
  const asOutcome = async (value: unknown) => {
    const resolved = await value;
    return resolved
      ? { status: 'ok', value: resolved }
      : { status: 'not_found' };
  };
  return {
    lookupAppleMusicByIsrc: mocks.lookupAppleMusicByIsrc,
    lookupDeezerByIsrc: mocks.lookupDeezerByIsrc,
    lookupSpotifyByIsrc: mocks.lookupSpotifyByIsrc,
    lookupAppleMusicByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupAppleMusicByIsrc(isrc, options)),
    lookupDeezerByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupDeezerByIsrc(isrc, options)),
    lookupSpotifyByIsrcOutcome: (isrc: string, options?: unknown) =>
      asOutcome(mocks.lookupSpotifyByIsrc(isrc, options)),
  };
});

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-recording-url', () => ({
  lookupMusicBrainzRecordingsByUrl: mocks.lookupMusicBrainzRecordingsByUrl,
}));

vi.mock('@/lib/spotify/client', () => ({
  isSpotifyAvailable: mocks.isSpotifyAvailable,
  spotifyClient: { requestJson: mocks.spotifyRequestJson },
}));

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  getMusicBrainzArtist: mocks.getMusicBrainzArtist,
  lookupMusicBrainzRecordingUrlRels: mocks.lookupMusicBrainzRecordingUrlRels,
  lookupMusicBrainzReleaseByBarcode: mocks.lookupMusicBrainzReleaseByBarcode,
  matchMusicBrainzArtistByName: mocks.matchMusicBrainzArtistByName,
  lookupMusicBrainzArtistsByUrl: mocks.lookupMusicBrainzArtistsByUrl,
}));

import { createDefaultInHouseSources } from './in-house-sources';
import { resetProviderCachesForTests } from './provider-read';

const MBID = '70d4e0a5-27bd-4c3a-b7bd-dc7c9cb1d4aa';

describe('music.youtube.com catalog URL identity', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    resetProviderCachesForTests();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => Response.json({ results: [] }));
    mocks.isSpotifyAvailable.mockReturnValue(true);
    mocks.lookupAppleMusicByIsrc.mockResolvedValue(null);
    mocks.lookupDeezerByIsrc.mockResolvedValue(null);
    mocks.lookupSpotifyByIsrc.mockResolvedValue(null);
    mocks.lookupMusicBrainzReleaseByBarcode.mockResolvedValue(null);
    mocks.lookupMusicBrainzRecordingsByUrl.mockResolvedValue([]);
    mocks.matchMusicBrainzArtistByName.mockResolvedValue({ status: 'none' });
    mocks.getMusicBrainzArtist.mockResolvedValue(null);
    mocks.lookupMusicBrainzArtistsByUrl.mockResolvedValue([]);
    mocks.lookupMusicBrainzRecordingUrlRels.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('verifies a watch URL as YouTube, not youtube_music', async () => {
    const href = 'https://music.youtube.com/watch?v=ljUtuoFt-8c';
    mocks.lookupMusicBrainzRecordingsByUrl.mockResolvedValue([
      {
        id: MBID,
        title: 'Smells Like Teen Spirit',
        artist: 'Nirvana',
        isrcs: ['USGF19942501'],
      },
    ]);
    mocks.lookupAppleMusicByIsrc.mockResolvedValue({
      isrc: 'USGF19942501',
      trackName: 'Smells Like Teen Spirit',
      artistName: 'Nirvana',
    });

    await expect(
      createDefaultInHouseSources().trackByUrl(href)
    ).resolves.toMatchObject({
      provider: 'youtube',
      title: 'Smells Like Teen Spirit',
      artist: 'Nirvana',
      url: href,
      isrc: null,
      provenance: 'musicbrainz_url_rel',
    });
    expect(mocks.lookupMusicBrainzRecordingsByUrl).toHaveBeenCalledWith(
      href,
      expect.any(AbortSignal)
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still abstains when the recording has several ISRCs', async () => {
    mocks.lookupMusicBrainzRecordingsByUrl.mockResolvedValue([
      {
        id: MBID,
        title: 'See You Again',
        artist: 'Wiz Khalifa',
        isrcs: ['USAT21500313', 'USAT21501111'],
      },
    ]);

    await expect(
      createDefaultInHouseSources().trackByUrl(
        'https://music.youtube.com/watch?v=xl8thVrlvjI'
      )
    ).resolves.toBeNull();
    expect(mocks.lookupDeezerByIsrc).not.toHaveBeenCalled();
  });

  it('still rejects a non-watch URL as unsupported', async () => {
    await expect(
      createDefaultInHouseSources().trackByUrl(
        'https://music.youtube.com/channel/UCexample'
      )
    ).rejects.toThrow('Catalog URL source unavailable: youtube_music');
    expect(mocks.lookupMusicBrainzRecordingsByUrl).not.toHaveBeenCalled();
  });
});
