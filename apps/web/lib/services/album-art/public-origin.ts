export const ALBUM_ART_OBJECT_PREFIX = 'artwork/generated';

// Shared by candidate storage and the browser's image CSP.
export function getAlbumArtR2PublicOrigin(): string | undefined {
  const value = process.env.ALBUM_ART_R2_PUBLIC_ORIGIN?.trim();
  if (!value) return;

  const url = URL.parse(value);
  if (
    url?.protocol === 'https:' &&
    (value === url.origin || value === `${url.origin}/`)
  ) {
    return url.origin;
  }
}
