/**
 * Static mapping and badge helpers for the suggested profiles carousel, kept
 * beside the component so the carousel file stays under the company size
 * budget.
 */
export type SlideDirection = 'left' | 'right' | null;

export function confidenceBadgeClass(confidence: number): string {
  if (confidence >= 0.8)
    return 'bg-surface-1 border border-subtle text-success';
  if (confidence >= 0.5)
    return 'bg-surface-1 border border-subtle text-warning';
  return 'bg-surface-1 border border-subtle text-error';
}

export const ICON_PLATFORM_MAP: Record<string, string> = {
  spotify: 'spotify',
  apple_music: 'apple_music',
  deezer: 'deezer',
  youtube_music: 'youtube',
  tidal: 'tidal',
  soundcloud: 'soundcloud',
  amazon_music: 'amazon',
  musicbrainz: 'website',
  instagram: 'instagram',
  twitter: 'x',
  tiktok: 'tiktok',
  facebook: 'facebook',
  youtube: 'youtube',
  twitch: 'twitch',
  discord: 'discord',
  bandcamp: 'bandcamp',
  website: 'website',
};
