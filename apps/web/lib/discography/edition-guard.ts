import { discoverEdition } from './edition';

// Public Spotify catalog benchmark UPCs. Apple US lookup, 2026-12:
// LOVE YOURSELF 承 'Her' and The Most Beautiful Moment in Life, Pt. 1.
export const publicAlbums = [
  { upc: '8804775083280', totalTracks: 9 },
  { upc: '8804775062179', totalTracks: 9 },
] as const;

export async function checkAlbumCoverage() {
  let failures = 0;
  for (const album of publicAlbums) {
    const services = new Set(['spotify']);
    try {
      await discoverEdition(
        { ...album, isrcs: [], storefront: 'us' },
        ['spotify'],
        async link => {
          services.add(link.providerId);
        }
      );
    } catch {
      // A partial response still counts if another service proved its edition.
    }
    if (services.size < 2) failures++;
  }
  return failures;
}
