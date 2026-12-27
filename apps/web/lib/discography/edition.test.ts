// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { type AlbumProof, discoverEdition } from './edition';
import { checkAlbumCoverage, publicAlbums } from './edition-guard';

const m = vi.hoisted(() => ({
  apple: vi.fn(),
  deezer: vi.fn(),
  songs: vi.fn(),
  track: vi.fn(),
  album: vi.fn(),
  detail: vi.fn(),
}));
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  isAppleMusicAvailable: () => true,
  lookupByUpc: m.apple,
  bulkLookupByIsrc: m.songs,
  getAlbum: m.album,
  MAX_ISRC_BATCH_SIZE: 25,
}));
vi.mock('@/lib/music-resolver/catalog-upc-sources', () => ({
  deezerAlbumsByUpc: m.deezer,
}));
vi.mock('./provider-isrc-lookups', () => ({
  lookupDeezerByIsrcOutcome: m.track,
}));
vi.mock('@/lib/music-resolver/provider-read', () => ({
  readGuardedProviderJson: m.detail,
}));
vi.mock('@/lib/rate-limit/provider-egress-limiters', () => ({
  appleMusicLookupLimiter: { limit: async () => ({ success: true }) },
}));
const pair = ['USABC2400001', 'USABC2400002'];
const ep = [...pair, 'USABC2400003', 'USABC2400004'];
const upc = '8804775083280';
const apple = (id: string, trackCount: number, code: string) => ({
  type: 'albums',
  id,
  attributes: { trackCount, upc: code },
});
beforeEach(() => {
  vi.resetAllMocks();
  m.apple.mockResolvedValue(null);
  m.deezer.mockResolvedValue([]);
  m.songs.mockImplementation(
    async (ids: string[]) =>
      new Map(
        ids.map(isrc => [
          isrc,
          {
            attributes: { isrc },
            relationships: {
              albums: { data: [{ type: 'albums', id: '123' }] },
            },
          },
        ])
      )
  );
  m.track.mockImplementation(async (isrc: string) => ({
    status: 'ok',
    value: { albumId: '456', isrc },
  }));
  m.album.mockResolvedValue(apple('123', 4, ''));
  m.detail.mockResolvedValue({
    status: 'ok',
    value: { type: 'album', id: 456, nb_tracks: 4 },
  });
});
async function resolve(
  isrcs: (string | null)[],
  code: string | null = null,
  totalTracks = isrcs.length
) {
  const saved: AlbumProof[] = [];
  await discoverEdition(
    { upc: code, totalTracks, isrcs, storefront: 'us' },
    [],
    async proof => {
      saved.push(proof);
    }
  );
  return saved.map(p => p.externalId).sort();
}
it('proves an EP by every ISRC independently on both services', async () => {
  expect(await resolve(ep)).toEqual(['123', '456']);
  m.track.mockResolvedValueOnce({
    status: 'ok',
    value: { albumId: '457', isrc: ep[0] },
  });
  expect(await resolve(ep)).toEqual(['123']);
});
it('rejects a deluxe, compilation, partial track list and wrong reported UPC', async () => {
  m.apple.mockResolvedValue(apple('999', 2, '111111111111'));
  m.deezer.mockResolvedValue([
    { upc: '222222222222', url: 'https://www.deezer.com/album/999' },
  ]);
  expect(await resolve(pair, upc)).toEqual([]);
  expect(await resolve([...ep, null])).toEqual([]);
  expect(await resolve(pair, null, 4)).toEqual([]);
  m.album.mockResolvedValue({
    ...apple('123', 4, ''),
    attributes: { trackCount: 4, isCompilation: true },
  });
  m.detail.mockResolvedValue({
    status: 'ok',
    value: { type: 'album', id: 456, nb_tracks: 4, record_type: 'compile' },
  });
  expect(await resolve(ep)).toEqual([]);
});
it('guards each public album and detects a single regression', async () => {
  // Recorded US iTunes lookup IDs and counts. Simulate MusicKit reporting
  // the matching UPC explicitly; the iTunes query itself is never proof.
  m.apple
    .mockResolvedValueOnce(apple('1596529064', 9, '8804775083280'))
    .mockResolvedValueOnce(apple('1596533063', 9, '8804775062179'));
  expect(await checkAlbumCoverage()).toBe(0);
  expect(m.apple.mock.calls.map(([id]) => id)).toEqual(
    publicAlbums.map(a => a.upc)
  );
  m.apple.mockResolvedValueOnce(apple('1596529064', 9, upc));
  expect(await checkAlbumCoverage()).toBe(1);
});
