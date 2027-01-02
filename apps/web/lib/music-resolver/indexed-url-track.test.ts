// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookups = vi.hoisted(() => ({
  byUrl: vi.fn(),
  detail: vi.fn(),
  apple: vi.fn(),
  spotify: vi.fn(),
  deezer: vi.fn(),
  aliases: vi.fn(),
}));

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-recording-url', () => ({
  lookupMusicBrainzRecordingsByUrl: lookups.byUrl,
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  executeWithCircuitBreaker: (read: () => unknown) => read(),
  musicBrainzRequest: lookups.detail,
}));
vi.mock('@/lib/discography/provider-links', () => ({
  lookupAppleMusicByIsrcOutcome: lookups.apple,
  lookupSpotifyByIsrcOutcome: lookups.spotify,
  lookupDeezerByIsrcOutcome: lookups.deezer,
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-artist-aliases', () => ({
  lookupMusicBrainzArtistNameAliases: lookups.aliases,
}));

import { resolveInHouse } from './in-house';
import type { CatalogTrack, InHouseSources } from './in-house-contracts';
import { verifyCatalogUrl } from './verified-catalog';

const URL = 'https://tidal.com/track/42';
const RECORDING = {
  id: '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae',
  title: 'Shape of You',
  artist: 'Ed Sheeran',
  isrcs: ['GBAHS1600463'],
};

function sources(trackByUrl: InHouseSources['trackByUrl']): InHouseSources {
  return {
    trackByUrl,
    trackByIsrc: vi.fn(async () => []),
    searchTracks: vi.fn(async () => []),
    albumByUpc: vi.fn(async () => null),
    albumByUrl: vi.fn(async () => null),
    searchAlbums: vi.fn(async () => []),
    artistCandidates: vi.fn(async () => []),
    artistByUrl: vi.fn(async () => []),
    artistByMbid: vi.fn(async () => null),
    urlRelsForIsrc: vi.fn(async () => []),
  };
}

describe('indexed YouTube and Tidal URLs', () => {
  beforeEach(() => {
    lookups.byUrl.mockReset();
    lookups.apple.mockReset();
    lookups.spotify.mockReset().mockResolvedValue({ status: 'skipped' });
    lookups.deezer.mockReset();
    lookups.aliases.mockReset();
    lookups.byUrl.mockResolvedValue([RECORDING]);
    lookups.aliases.mockResolvedValue([]);
  });

  it('keeps the song when Deezer confirms the same artist and title, and does not fan the ISRC out', async () => {
    lookups.apple.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: RECORDING.isrcs[0],
        trackName: 'Shape of You',
        artistName: 'Ed Sheeran',
      },
    });
    const direct = await verifyCatalogUrl(URL, 'tidal', 'track');
    expect(direct).toMatchObject({
      provider: 'tidal',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      isrc: null,
      provenance: 'musicbrainz_url_rel',
    } satisfies Partial<CatalogTrack>);

    const active = sources(async () => direct);
    const resolved = await resolveInHouse({ kind: 'track', url: URL }, active);
    expect(resolved).toMatchObject({
      status: 'resolved',
      isrc: 'GBAHS1600463',
      links: [{ provider: 'tidal', url: URL }],
    });
    expect(active.trackByIsrc).not.toHaveBeenCalled();
    expect(active.urlRelsForIsrc).not.toHaveBeenCalled();
    expect(lookups.deezer).not.toHaveBeenCalled();
    expect(lookups.aliases).not.toHaveBeenCalled();
  });

  it('keeps a YouTube song when Deezer uses an exact MusicBrainz name alias', async () => {
    const artistId = '09d4a85c-4916-4b4e-bc96-c4cfcf371046';
    lookups.byUrl.mockResolvedValue([
      {
        id: 'd3b47582-8395-4b55-b428-b64eca7761d0',
        title: 'KICK BACK',
        artist: '米津玄師',
        artistId,
        isrcs: ['JPU902203702'],
      },
    ]);
    lookups.apple.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: 'JPU902203702',
        trackName: 'KICK BACK',
        artistName: 'Kenshi Yonezu',
      },
    });
    lookups.aliases.mockResolvedValue(['Kenshi Yonezu']);

    await expect(
      verifyCatalogUrl(
        'https://music.youtube.com/watch?v=5ICmO8CqdUY',
        'youtube',
        'track'
      )
    ).resolves.toMatchObject({
      provider: 'youtube',
      title: 'KICK BACK',
      artist: '米津玄師',
      isrc: null,
    });
    expect(lookups.aliases).toHaveBeenCalledWith(
      artistId,
      expect.any(AbortSignal)
    );
  });

  it('abstains when the Deezer artist is a different person or only part of the alias', async () => {
    lookups.byUrl.mockResolvedValue([
      {
        ...RECORDING,
        artist: '米津玄師',
        artistId: '09d4a85c-4916-4b4e-bc96-c4cfcf371046',
      },
    ]);
    lookups.apple.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: RECORDING.isrcs[0],
        trackName: 'Shape of You',
        artistName: 'Someone Else',
      },
    });
    lookups.aliases.mockResolvedValue(['Kenshi Yonezu']);
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();

    lookups.apple.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: RECORDING.isrcs[0],
        trackName: 'Shape of You',
        artistName: 'Kenshi',
      },
    });
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
  });

  it('abstains when Deezer names a different song', async () => {
    lookups.apple.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: RECORDING.isrcs[0],
        trackName: 'Other',
        artistName: 'Ed Sheeran',
      },
    });
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
  });

  it('keeps the indexed recording when Deezer is down', async () => {
    lookups.apple.mockResolvedValue({
      status: 'upstream_error',
      httpStatus: 503,
    });
    lookups.spotify.mockResolvedValue({
      status: 'ok',
      value: {
        isrc: RECORDING.isrcs[0],
        trackName: RECORDING.title,
        artistName: RECORDING.artist,
      },
    });
    await expect(
      verifyCatalogUrl(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'youtube',
        'track'
      )
    ).resolves.toMatchObject({
      provider: 'youtube',
      isrc: null,
      title: 'Shape of You',
    });
  });

  it.each([undefined, 'USRC17607839'])(
    'abstains without a matching reported code: %s',
    async isrc => {
      lookups.apple.mockResolvedValue({
        status: 'ok',
        value: {
          isrc,
          trackName: RECORDING.title,
          artistName: RECORDING.artist,
        },
      });
      await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
      expect(lookups.deezer).not.toHaveBeenCalled();
    }
  );

  it('requires matching recording, credit, title and length without a DSP code', async () => {
    lookups.apple.mockResolvedValue({ status: 'not_found' });
    lookups.byUrl.mockResolvedValue([{ ...RECORDING, durationMs: 213000 }]);
    const match = {
      id: RECORDING.id,
      isrcs: RECORDING.isrcs,
      title: RECORDING.title,
      length: 213000,
      'artist-credit': [{ name: RECORDING.artist }],
    };
    lookups.detail.mockResolvedValue(match);
    await expect(
      verifyCatalogUrl(URL, 'tidal', 'track')
    ).resolves.toMatchObject({ provider: 'tidal' });
    for (const conflict of [
      { id: 'other' },
      { title: 'Other' },
      { length: 213001 },
      { 'artist-credit': [] },
    ]) {
      lookups.detail.mockResolvedValue({ ...match, ...conflict });
      await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
    }
    expect(lookups.deezer).not.toHaveBeenCalled();
  });

  it('abstains when the recording has more than one ISRC', async () => {
    lookups.byUrl.mockResolvedValue([
      { ...RECORDING, isrcs: ['GBAHS1600463', 'USRC17607839'] },
    ]);
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
    expect(lookups.deezer).not.toHaveBeenCalled();
  });
});
