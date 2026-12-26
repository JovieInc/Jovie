import { expect, vi } from 'vitest';
import type {
  SpotifyAlbum,
  SpotifyAlbumFull,
  SpotifyTrackFull,
} from '@/lib/spotify';

vi.mock('@/lib/discography/musicfetch', () => ({
  isMusicfetchAvailable: () => false,
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzRecordingUrlRels: async () => [],
}));
vi.mock('@/lib/dsp-enrichment/providers/apple-music', () => ({
  isAppleMusicAvailable: () => true,
  MAX_ISRC_BATCH_SIZE: 25,
  lookupByUpc: async () => ({
    type: 'albums',
    id: '123',
    attributes: {
      upc: '0123456789012',
      trackCount: 2,
      url: 'https://music.apple.com/us/album/pair/123',
    },
  }),
  bulkLookupByIsrc: async (ids: string[]) =>
    new Map(
      ids.map(isrc => [
        isrc,
        {
          id: isrc,
          attributes: {
            isrc,
            url: 'https://music.apple.com/us/album/pair/123?i=123',
          },
        },
      ])
    ),
}));
vi.mock('@/lib/music-resolver/catalog-upc-sources', () => ({
  deezerAlbumsByUpc: async () => [
    { url: 'https://www.deezer.com/album/456', upc: '123456789012' },
  ],
}));
vi.mock('@/lib/discography/provider-links', () => ({
  lookupSpotifyByIsrc: async () => null,
  lookupDeezerByIsrc: async () => ({
    albumUrl: 'https://www.deezer.com/album/456',
    albumId: '456',
  }),
}));
export const queueCatalogPages = vi.fn();
vi.mock('@/lib/discography/discovery-job', () => ({
  queueCatalogPages,
  queueDiscovery: vi.fn(),
}));

export async function checkFreshImport() {
  const { importReleasesFromSpotify } = await import(
    '@/lib/discography/spotify-import'
  );
  const { getSpotifyArtistAlbums, getSpotifyAlbums, getSpotifyTracks } =
    await import('@/lib/spotify');
  const { upsertReleaseTrack } = await import('@/lib/discography/queries');
  const tracks = [1, 2].map(n => ({
    id: 'test-track-' + n,
    name: 'Track ' + n,
    artists: [{ id: 'artist-1', name: 'Test Artist' }],
    external_ids: { isrc: 'USABC240000' + n },
    duration_ms: 180000,
    track_number: n,
    disc_number: 1,
    explicit: false,
    preview_url: null,
    uri: 'spotify:track:test' + n,
  }));
  const album = {
    id: 'new-album',
    name: 'Test Pair',
    artists: tracks[0].artists,
    album_type: 'single',
    total_tracks: 2,
    release_date: '2024-01-01',
    release_date_precision: 'day',
    images: [],
    uri: 'spotify:album:new-album',
    external_urls: { spotify: 'https://open.spotify.com/album/new-album' },
    external_ids: { upc: '123456789012' },
    tracks: { items: tracks, total: 2, next: null },
    copyrights: [],
  };
  vi.mocked(getSpotifyArtistAlbums, { partial: true }).mockResolvedValueOnce({
    albums: [album as unknown as SpotifyAlbum],
    total: 1,
    complete: true,
  });
  vi.mocked(getSpotifyAlbums).mockResolvedValueOnce([
    album as unknown as SpotifyAlbumFull,
  ]);
  vi.mocked(getSpotifyTracks).mockResolvedValueOnce(
    tracks as unknown as SpotifyTrackFull[]
  );
  const imported = await importReleasesFromSpotify(
    'profile-123',
    '6Ghvu1VvMGScGpOUJBAHNH'
  );
  const { queueDiscovery } = await import('@/lib/discography/discovery-job');
  expect(queueDiscovery).toHaveBeenCalledWith('release-1', 'profile-123', 'us');
  expect(imported.imported).toBe(1);
  expect(upsertReleaseTrack).toHaveBeenCalledTimes(2);
  const { upsertProviderLink } = await import('@/lib/discography/queries');
  const services = () =>
    vi
      .mocked(upsertProviderLink)
      .mock.calls.filter(([link]) => 'releaseId' in link)
      .map(([link]) => link.providerId);
  expect(services()).toEqual(['spotify']);
  const { discoverLinksForRelease } = await vi.importActual<
    typeof import('@/lib/discography/discovery')
  >('@/lib/discography/discovery');
  const result = await discoverLinksForRelease('release-1', ['spotify']);
  expect({
    services: services().sort(),
    candidates: result.recordingCandidates.length,
  }).toEqual({
    services: ['apple_music', 'deezer', 'spotify'],
    candidates: 0,
  });
}
