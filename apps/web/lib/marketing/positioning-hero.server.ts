import 'server-only';

import { readFile } from 'node:fs/promises';
import { resolveMonorepoPath } from '@/lib/filesystem-paths';

const POSITIONING_PATH = resolveMonorepoPath(
  'canon',
  'positioning-variants.json'
);

const SURFACE_KEY = 'artist_profiles.hero';
const CONTROL_VARIANT_ID = 'v1-artist-profiles';

/** Two-line hero clamp expects an explicit break (marketing-h1-max-two-lines). */
export function formatArtistProfilesHeroHeadline(oneLiner: string): string {
  if (oneLiner.includes('\n')) return oneLiner;
  const words = oneLiner.trim().split(/\s+/);
  if (words.length <= 4) return oneLiner;
  // Keep the first line short so the F-layout column does not wrap it
  // before marketing-h1-max-two-lines can show the second line.
  const firstLineWords = words.length >= 7 ? 3 : Math.ceil(words.length / 2);
  const secondWords = words.slice(firstLineWords);
  if (secondWords.length >= 2) {
    const tail = secondWords.slice(-2).join('\u00a0');
    const lead = secondWords.slice(0, -2).join(' ');
    const secondLine = lead ? `${lead} ${tail}` : tail;
    return `${words.slice(0, firstLineWords).join(' ')}\n${secondLine}`;
  }
  return `${words.slice(0, firstLineWords).join(' ')}\n${secondWords.join(' ')}`;
}

/** Live expansion stays off: only the control line ships until growth gates clear. */
export async function resolveArtistProfilesHeroHeadline(): Promise<{
  readonly variantId: string;
  readonly headline: string;
}> {
  try {
    const raw = JSON.parse(await readFile(POSITIONING_PATH, 'utf8')) as {
      variants?: Array<{
        id: string;
        status?: string;
        lines?: { one_liner?: string };
      }>;
    };
    const control =
      raw.variants?.find(v => v.id === CONTROL_VARIANT_ID) ??
      raw.variants?.find(v => v.status === 'control');
    const oneLiner =
      control?.lines?.one_liner ??
      'Artist profiles that turn each release into fans';
    return {
      variantId: control?.id ?? CONTROL_VARIANT_ID,
      headline: formatArtistProfilesHeroHeadline(oneLiner),
    };
  } catch {
    return {
      variantId: CONTROL_VARIANT_ID,
      headline: formatArtistProfilesHeroHeadline(
        'Artist profiles that turn each release into fans'
      ),
    };
  }
}

export function positioningHeroSurfaceKey(): string {
  return SURFACE_KEY;
}
