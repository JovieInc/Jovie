// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookups = vi.hoisted(() => ({
  byUrl: vi.fn(),
  deezer: vi.fn(),
  aliases: vi.fn(),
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
    lookups.deezer.mockReset();
    lookups.aliases.mockReset();
    lookups.byUrl.mockResolvedValue([RECORDING]);
    lookups.aliases.mockResolvedValue([]);
  });

  it('keeps the song when Deezer confirms the same artist and title, and does not fan the ISRC out', async () => {
    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: { title: 'Shape of You', artistName: 'Ed Sheeran' },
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
    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: { title: 'KICK BACK', artistName: 'Kenshi Yonezu' },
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
    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: { title: 'Shape of You', artistName: 'Someone Else' },
    });
    lookups.aliases.mockResolvedValue(['Kenshi Yonezu']);
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();

    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: { title: 'Shape of You', artistName: 'Kenshi' },
    });
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
  });

  it('abstains when Deezer names a different song', async () => {
    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: { title: 'Other', artistName: 'Ed Sheeran' },
    });
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
  });

  it('keeps the indexed recording when Deezer is down', async () => {
    lookups.deezer.mockResolvedValue({
      status: 'upstream_error',
      httpStatus: 503,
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

  it('abstains without asking Deezer when several ISRCs have no duration', async () => {
    lookups.byUrl.mockResolvedValue([
      { ...RECORDING, isrcs: ['GBAHS1600463', 'USRC17607839'] },
    ]);
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
    expect(lookups.deezer).not.toHaveBeenCalled();
  });

  it('adopts the one Deezer-confirmed ISRC when the recording has several, in either order', async () => {
    const several = {
      ...RECORDING,
      durationMs: 233_000,
      isrcs: ['GBAHS1600463', 'USRC17607839'],
    };
    lookups.byUrl.mockResolvedValue([several]);
    lookups.deezer.mockImplementation(async (isrc: string) =>
      isrc === 'GBAHS1600463'
        ? {
            status: 'ok',
            value: {
              title: 'Shape of You',
              artistName: 'Ed Sheeran',
              durationMs: 233_000,
            },
          }
        : { status: 'not_found' }
    );

    const direct = await verifyCatalogUrl(URL, 'tidal', 'track');
    expect(direct).toMatchObject({
      provider: 'tidal',
      title: 'Shape of You',
      isrc: null,
    });
    const active = sources(async () => direct);
    const resolved = await resolveInHouse({ kind: 'track', url: URL }, active);
    expect(resolved).toMatchObject({
      status: 'resolved',
      isrc: 'GBAHS1600463',
      links: [{ provider: 'tidal', url: URL }],
    });
    expect(active.trackByIsrc).not.toHaveBeenCalled();
    expect(active.urlRelsForIsrc).not.toHaveBeenCalled();

    lookups.byUrl.mockResolvedValue([
      { ...several, isrcs: [...several.isrcs].reverse() },
    ]);
    const youtubeUrl = 'https://music.youtube.com/watch?v=xl8thVrlvjI';
    const reversed = await verifyCatalogUrl(youtubeUrl, 'youtube', 'track');
    expect(reversed).toMatchObject({
      provider: 'youtube',
      title: 'Shape of You',
      isrc: null,
    });
    const youtube = sources(async () => reversed);
    await expect(
      resolveInHouse({ kind: 'track', url: youtubeUrl }, youtube)
    ).resolves.toMatchObject({ isrc: 'GBAHS1600463' });
    expect(youtube.trackByIsrc).not.toHaveBeenCalled();
  });

  it('abstains when two ISRCs confirm the same artist, title and duration', async () => {
    lookups.byUrl.mockResolvedValue([
      {
        ...RECORDING,
        durationMs: 233_000,
        isrcs: ['GBAHS1600463', 'USRC17607839'],
      },
    ]);
    lookups.deezer.mockResolvedValue({
      status: 'ok',
      value: {
        title: 'Shape of You',
        artistName: 'Ed Sheeran',
        durationMs: 233_000,
      },
    });
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
  });
});
