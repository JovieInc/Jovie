import { BASE_URL } from '@/constants/app';

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const PROFILE_OG_ALT =
  'Artist profile card on Jovie with photo and name';
export const RELEASE_OG_ALT =
  'Release share card on Jovie with artwork, title and artist';

export function buildOgImageMetadata(alt: string, ...pageSegments: string[]) {
  const url = new URL(BASE_URL);
  url.pathname = `/${pageSegments.map(encodeURIComponent).join('/')}/opengraph-image`;
  return { url: url.href, alt, type: 'image/png', ...OG_SIZE };
}
