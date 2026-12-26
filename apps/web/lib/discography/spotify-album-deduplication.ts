import type { SpotifyAlbum, SpotifyAlbumFull } from '@/lib/spotify';

export function normalizeReleaseIdentity(value: string): string {
  return value
    .normalize('NFKD')
    .replaceAll(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function getSpotifyAlbumIdentity(album: SpotifyAlbum): string {
  const artists = album.artists
    .map(artist => artist.id || normalizeReleaseIdentity(artist.name))
    .sort((left, right) => left.localeCompare(right))
    .join(':');

  return `${normalizeReleaseIdentity(album.name)}:${artists}:${album.release_date}`;
}

function getAlbumMetadataScore(
  album: SpotifyAlbum,
  fullAlbum: SpotifyAlbumFull | undefined
): number {
  const images = fullAlbum?.images?.length ?? album.images.length;
  const tracks = fullAlbum?.tracks?.items ?? [];

  return (
    (fullAlbum?.external_ids?.upc ? 8 : 0) +
    (images > 0 ? 4 : 0) +
    tracks.filter(track => track.preview_url).length * 2 +
    tracks.filter(track => track.external_ids?.isrc).length
  );
}

export function dedupeSpotifyAlbums(
  albums: readonly SpotifyAlbum[],
  fullAlbumMap: ReadonlyMap<string, SpotifyAlbumFull>
): SpotifyAlbum[] {
  const canonicalByIdentity = new Map<string, SpotifyAlbum>();

  for (const album of albums) {
    const identity = getSpotifyAlbumIdentity(album);
    const existing = canonicalByIdentity.get(identity);
    if (
      !existing ||
      getAlbumMetadataScore(album, fullAlbumMap.get(album.id)) >
        getAlbumMetadataScore(existing, fullAlbumMap.get(existing.id))
    ) {
      canonicalByIdentity.set(identity, album);
    }
  }

  return [...canonicalByIdentity.values()];
}
