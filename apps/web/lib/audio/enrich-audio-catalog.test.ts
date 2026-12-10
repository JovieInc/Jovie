import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDspCaches } from '@/lib/dsp-enrichment/cache';
import { lookupByIsrc } from '@/lib/dsp-enrichment/providers/apple-music';
import { lookupMusicBrainzByIsrc } from '@/lib/dsp-enrichment/providers/musicbrainz';
import { enrichAudioCatalog } from './enrich-audio-catalog';

vi.mock('@/lib/dsp-enrichment/providers/apple-music', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/dsp-enrichment/providers/apple-music')
  >()),
  lookupByIsrc: vi.fn(),
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzByIsrc: vi.fn(),
}));

const isrc = 'USABC2300001';
const apple = vi.mocked(lookupByIsrc);
const musicBrainz = vi.mocked(lookupMusicBrainzByIsrc);

beforeEach(() => {
  clearDspCaches();
  apple.mockReset().mockResolvedValue(null);
  musicBrainz.mockReset().mockResolvedValue([]);
});

describe('enrichAudioCatalog', () => {
  it('keeps file values, prefers Apple Music, and fills gaps from MusicBrainz', async () => {
    apple.mockResolvedValue({
      id: '123',
      type: 'songs',
      attributes: {
        name: 'Apple title',
        artistName: 'Apple artist',
        url: 'https://music.apple.com/us/song/123',
        isrc,
        genreNames: ['Electronic'],
        artwork: {
          url: 'https://example.com/{w}x{h}.jpg',
          width: 600,
          height: 600,
        },
      },
    });
    musicBrainz.mockResolvedValue([
      {
        id: 'recording',
        title: 'MusicBrainz title',
        'first-release-date': '2023',
      },
    ]);

    const current = { title: { value: 'File title', source: 'file' as const } };
    const result = await enrichAudioCatalog('us-abc-23-00001', current);

    expect(result).toEqual({
      metadata: {
        title: current.title,
        artists: { value: ['Apple artist'], source: 'apple-music' },
        genre: { value: 'Electronic', source: 'apple-music' },
        releaseDate: { value: '2023', source: 'musicbrainz' },
        artworkUrl: {
          value: 'https://example.com/600x600.jpg',
          source: 'apple-music',
        },
      },
      failedSources: [],
    });
    expect(apple).toHaveBeenCalledWith(isrc);
    expect(musicBrainz).toHaveBeenCalledWith(isrc);
    expect(apple.mock.invocationCallOrder[0]).toBeLessThan(
      musicBrainz.mock.invocationCallOrder[0]
    );
    expect(await enrichAudioCatalog(isrc, current)).toEqual(result);
    expect(apple).toHaveBeenCalledTimes(1);
    expect(musicBrainz).toHaveBeenCalledTimes(1);
  });

  it('returns available values and identifies a provider that needs retry', async () => {
    apple.mockRejectedValue(new Error('timeout'));
    musicBrainz.mockResolvedValue([
      { id: 'recording', title: 'Fallback title' },
    ]);

    expect(await enrichAudioCatalog(isrc, {})).toEqual({
      metadata: { title: { value: 'Fallback title', source: 'musicbrainz' } },
      failedSources: ['apple-music'],
    });
  });

  it('leaves ambiguous MusicBrainz matches unresolved', async () => {
    musicBrainz.mockResolvedValue([
      { id: 'first', title: 'First' },
      { id: 'second', title: 'Second' },
    ]);
    expect((await enrichAudioCatalog(isrc, {})).metadata.title).toBeUndefined();
  });

  it('keeps known values without requesting either provider', async () => {
    const current = {
      title: { value: 'Song', source: 'file' },
      artists: { value: ['Artist'], source: 'file' },
      genre: { value: 'Pop', source: 'file' },
      releaseDate: { value: '2023', source: 'file' },
      label: { value: 'Label', source: 'file' },
      artworkUrl: { value: 'https://example.com/cover.jpg', source: 'file' },
    } as const;
    expect(await enrichAudioCatalog(isrc, current)).toEqual({
      metadata: current,
      failedSources: [],
    });
    expect(apple).not.toHaveBeenCalled();
    expect(musicBrainz).not.toHaveBeenCalled();
  });

  it('discards Apple results with a mismatched ISRC and uses the original release date', async () => {
    apple.mockResolvedValue({
      id: '123',
      type: 'songs',
      attributes: {
        name: 'Wrong track',
        artistName: 'Wrong artist',
        url: 'https://music.apple.com/us/song/123',
        isrc: 'USABC2300002',
      },
    });
    musicBrainz.mockResolvedValue([
      {
        id: 'recording',
        title: 'Song',
        'artist-credit': [
          { name: 'Alias', artist: { id: 'artist-1', name: 'Artist' } },
          { name: '', artist: { id: 'artist-2', name: 'Guest' } },
        ],
        releases: [
          { id: 'later', title: 'Reissue', date: '2024-02' },
          { id: 'original', title: 'Original', date: '2023-03-02' },
        ],
      },
    ]);
    expect((await enrichAudioCatalog(isrc, {})).metadata).toEqual({
      title: { value: 'Song', source: 'musicbrainz' },
      artists: { value: ['Alias', 'Guest'], source: 'musicbrainz' },
      releaseDate: { value: '2023-03-02', source: 'musicbrainz' },
    });
  });

  it('retains the current metadata when MusicBrainz fails', async () => {
    musicBrainz.mockRejectedValue(new Error('rate limited'));
    expect(await enrichAudioCatalog(isrc, {})).toEqual({
      metadata: {},
      failedSources: ['musicbrainz'],
    });
  });

  it('makes no provider calls for an invalid ISRC', async () => {
    expect(await enrichAudioCatalog('unknown', {})).toEqual({
      metadata: {},
      failedSources: [],
    });
    expect(apple).not.toHaveBeenCalled();
    expect(musicBrainz).not.toHaveBeenCalled();
  });
});
