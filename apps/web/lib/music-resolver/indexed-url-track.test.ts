// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookups = vi.hoisted(() => ({
  byUrl: vi.fn(),
  deezer: vi.fn(),
}));

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz-recording-url', () => ({
  lookupMusicBrainzRecordingsByUrl: lookups.byUrl,
}));
vi.mock('@/lib/discography/provider-links', () => ({
  lookupDeezerByIsrcOutcome: lookups.deezer,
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
    lookups.byUrl.mockResolvedValue([RECORDING]);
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

  it('abstains when the recording has more than one ISRC', async () => {
    lookups.byUrl.mockResolvedValue([
      { ...RECORDING, isrcs: ['GBAHS1600463', 'USRC17607839'] },
    ]);
    await expect(verifyCatalogUrl(URL, 'tidal', 'track')).resolves.toBeNull();
    expect(lookups.deezer).not.toHaveBeenCalled();
  });
});
