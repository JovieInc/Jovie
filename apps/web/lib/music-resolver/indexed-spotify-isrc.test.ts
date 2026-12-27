// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookups = vi.hoisted(() => ({
  byUrl: vi.fn(),
  deezer: vi.fn(),
  aliases: vi.fn(),
}));

vi.mock('@/lib/spotify/client', () => ({
  isSpotifyAvailable: () => false,
  spotifyClient: { requestJson: vi.fn() },
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-recording-url', () => ({
  lookupMusicBrainzRecordingsByUrl: lookups.byUrl,
}));
vi.mock('@/lib/discography/provider-links', () => ({
  lookupDeezerByIsrcOutcome: lookups.deezer,
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-artist-aliases', () => ({
  lookupMusicBrainzArtistNameAliases: lookups.aliases,
}));

import { resolveInHouse } from './in-house';
import type { InHouseSources } from './in-house-contracts';
import { verifyCatalogUrl } from './verified-catalog';

const URL = 'https://open.spotify.com/track/0FE9t6xYkqWXU2ahLh6D8X';
const RECORDING = {
  id: 'd7500dd6-b815-4299-88c6-3fbda358f1fc',
  title: 'Shape of You',
  artist: 'Ed Sheeran',
  durationMs: 233_000,
  isrcs: ['GBAHS1600463', 'GBAHS1700003', 'GBAHS1700050'],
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

function deezer(value: {
  title: string;
  artistName: string;
  durationMs: number;
}) {
  return {
    status: 'ok' as const,
    value: {
      ...value,
      url: 'https://www.deezer.com/track/1',
      trackId: '1',
    },
  };
}

describe('indexed Spotify multi-ISRC', () => {
  beforeEach(() => {
    lookups.byUrl.mockReset();
    lookups.deezer.mockReset();
    lookups.aliases.mockReset();
    lookups.aliases.mockResolvedValue([]);
    lookups.byUrl.mockResolvedValue([RECORDING]);
    lookups.deezer.mockImplementation(async (isrc: string) => {
      if (isrc === 'GBAHS1600463') {
        return deezer({
          title: 'Shape of You',
          artistName: 'Ed Sheeran',
          durationMs: 233_000,
        });
      }
      return { status: 'not_found' };
    });
  });

  it('adopts the one ISRC Deezer confirms and does not fan it out', async () => {
    const direct = await verifyCatalogUrl(URL, 'spotify', 'track');
    expect(direct).toMatchObject({
      provider: 'spotify',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      isrc: null,
    });

    const active = sources(async () => direct);
    const resolved = await resolveInHouse({ kind: 'track', url: URL }, active);
    expect(resolved).toMatchObject({
      status: 'resolved',
      isrc: 'GBAHS1600463',
      links: [{ provider: 'spotify', url: URL }],
    });
    expect(active.trackByIsrc).not.toHaveBeenCalled();
    expect(active.urlRelsForIsrc).not.toHaveBeenCalled();
  });

  it('keeps a single ISRC without asking Deezer', async () => {
    lookups.byUrl.mockResolvedValue([
      { ...RECORDING, isrcs: ['GBAHS1600463'] },
    ]);
    await expect(
      verifyCatalogUrl(URL, 'spotify', 'track')
    ).resolves.toMatchObject({
      isrc: null,
      title: 'Shape of You',
    });
    expect(lookups.deezer).not.toHaveBeenCalled();
  });

  it('abstains when two ISRCs confirm the same duration', async () => {
    lookups.deezer.mockImplementation(async (isrc: string) =>
      isrc === 'GBAHS1700050'
        ? { status: 'not_found' }
        : deezer({
            title: 'Shape of You',
            artistName: 'Ed Sheeran',
            durationMs: 233_000,
          })
    );
    await expect(verifyCatalogUrl(URL, 'spotify', 'track')).rejects.toThrow(
      'Spotify catalog source unavailable'
    );
  });

  it('abstains when duration, title, or Deezer itself does not confirm', async () => {
    lookups.deezer.mockResolvedValue(
      deezer({
        title: 'Shape of You',
        artistName: 'Ed Sheeran',
        durationMs: 260_000,
      })
    );
    await expect(verifyCatalogUrl(URL, 'spotify', 'track')).rejects.toThrow(
      'Spotify catalog source unavailable'
    );

    lookups.deezer.mockResolvedValue(
      deezer({
        title: 'Other',
        artistName: 'Ed Sheeran',
        durationMs: 233_000,
      })
    );
    await expect(verifyCatalogUrl(URL, 'spotify', 'track')).rejects.toThrow(
      'Spotify catalog source unavailable'
    );

    lookups.deezer.mockResolvedValue({
      status: 'upstream_error',
      httpStatus: 503,
    });
    await expect(verifyCatalogUrl(URL, 'spotify', 'track')).rejects.toThrow(
      'Spotify catalog source unavailable'
    );
  });

  it('abstains without calling Deezer when the recording has no duration', async () => {
    lookups.byUrl.mockResolvedValue([{ ...RECORDING, durationMs: undefined }]);
    await expect(verifyCatalogUrl(URL, 'spotify', 'track')).rejects.toThrow(
      'Spotify catalog source unavailable'
    );
    expect(lookups.deezer).not.toHaveBeenCalled();
  });

  it('adopts the one confirmed ISRC when Deezer uses an exact name alias', async () => {
    const artistId = '09d4a85c-4916-4b4e-bc96-c4cfcf371046';
    lookups.byUrl.mockResolvedValue([
      {
        ...RECORDING,
        title: 'KICK BACK',
        artist: '米津玄師',
        artistId,
      },
    ]);
    lookups.aliases.mockResolvedValue(['Kenshi Yonezu']);
    lookups.deezer.mockImplementation(async (isrc: string) =>
      isrc === 'GBAHS1600463'
        ? deezer({
            title: 'KICK BACK',
            artistName: 'Kenshi Yonezu',
            durationMs: 233_000,
          })
        : { status: 'not_found' }
    );

    await expect(
      verifyCatalogUrl(URL, 'spotify', 'track')
    ).resolves.toMatchObject({
      title: 'KICK BACK',
      artist: '米津玄師',
      isrc: null,
    });
    expect(lookups.aliases).toHaveBeenCalledWith(
      artistId,
      expect.any(AbortSignal)
    );
  });
});
