import { DEMO_ARTIST_IVO_LINDQVIST } from '@/data/demoArtists';

const LEAD = DEMO_ARTIST_IVO_LINDQVIST.releases[0];
if (!LEAD) throw new Error('Demo lead release missing.');

/**
 * The one demo release every /product/* release page shows (JOV-17951):
 * the shared demo artist's lead single, with its cover. It replaces the
 * per-page fixtures (Night Drive, Harbor, Northline). Invented, never a real
 * release; the artist reads as "Example creator" on marketing surfaces.
 */
export const FEATURE_DEMO_RELEASE = {
  title: LEAD.title,
  artist: LEAD.byline,
  coverSrc: LEAD.src,
  handle: DEMO_ARTIST_IVO_LINDQVIST.handle,
  slug: 'slow-weather',
  details: `Single, ${LEAD.year}`,
} as const;

/** Search URL for the demo release on one service, never a real track id. */
export function featureDemoSearchQuery(): string {
  return `${FEATURE_DEMO_RELEASE.title} ${FEATURE_DEMO_RELEASE.artist}`;
}
