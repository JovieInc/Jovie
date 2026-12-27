import { DEMO_ARTIST_COVERS } from '@/lib/demo-artist-releases';

/** Keep the public profile and the released catalog on the same artwork. */
export function showcaseArtwork<T extends string | null | undefined>(
  url: T
): string | T {
  if (url === DEMO_ARTIST_COVERS.nightFerry)
    return '/images/demo/artwork-3.png';
  if (url === DEMO_ARTIST_COVERS.glassCoast)
    return DEMO_ARTIST_COVERS.paperSatellites;
  return url;
}
