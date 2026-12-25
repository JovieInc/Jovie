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

/** Icon ids that are not the platform key. Identity ids fall through to the key. */
export const ICON_PLATFORM_MAP: Record<string, string> = {
  youtube_music: 'youtube',
  amazon_music: 'amazon',
  musicbrainz: 'website',
  twitter: 'x',
};
