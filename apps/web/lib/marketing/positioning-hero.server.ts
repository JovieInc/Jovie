import 'server-only';

import { readFileSync } from 'node:fs';
import { resolveMonorepoPath } from '@/lib/filesystem-paths';

const POSITIONING_PATH = resolveMonorepoPath(
  'canon',
  'positioning-variants.json'
);

const SURFACE_KEY = 'artist_profiles.hero';
const CONTROL_VARIANT_ID = 'v1-artist-profiles';

/** Live expansion stays off: only the control line ships until growth gates clear. */
export function resolveArtistProfilesHeroHeadline(): {
  readonly variantId: string;
  readonly headline: string;
} {
  try {
    const raw = JSON.parse(readFileSync(POSITIONING_PATH, 'utf8')) as {
      variants?: Array<{
        id: string;
        status?: string;
        lines?: { one_liner?: string };
      }>;
    };
    const control =
      raw.variants?.find(v => v.id === CONTROL_VARIANT_ID) ??
      raw.variants?.find(v => v.status === 'control');
    const headline =
      control?.lines?.one_liner ??
      'Artist profiles that turn each release into fans';
    return { variantId: control?.id ?? CONTROL_VARIANT_ID, headline };
  } catch {
    return {
      variantId: CONTROL_VARIANT_ID,
      headline: 'Artist profiles that turn each release into fans',
    };
  }
}

export function positioningHeroSurfaceKey(): string {
  return SURFACE_KEY;
}
