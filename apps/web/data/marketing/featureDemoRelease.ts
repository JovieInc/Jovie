import { DEMO_ARTIST_IVO_LINDQVIST } from '@/data/demoArtists';
import { DEMO_ARTIST_RELEASES } from '@/lib/demo-artist-releases';

const LEAD = DEMO_ARTIST_IVO_LINDQVIST.releases[0];
if (!LEAD) throw new Error('Demo lead release missing.');
const LEAD_RECORD = DEMO_ARTIST_RELEASES.find(
  release => release.title === LEAD.title
);
if (!LEAD_RECORD) throw new Error('Demo lead release record missing.');

const RELEASE_TYPE_LABEL: Record<string, string> = {
  album: 'Album',
  ep: 'EP',
  single: 'Single',
};

/**
 * The one demo release every /product/* release page shows (JOV-17951):
 * the shared demo artist's lead release, with its cover. Its slug, type
 * and year come from the same record the app's demo uses. It replaces the
 * per-page fixtures (Night Drive, Harbor, Northline). Invented, never a real
 * release; the artist reads as "Example creator" on marketing surfaces.
 */
export const FEATURE_DEMO_RELEASE = {
  title: LEAD.title,
  artist: LEAD.byline,
  coverSrc: LEAD.src,
  handle: DEMO_ARTIST_IVO_LINDQVIST.handle,
  slug: LEAD_RECORD.slug,
  details: `${RELEASE_TYPE_LABEL[LEAD_RECORD.releaseType] ?? 'Release'}, ${LEAD_RECORD.releaseDate.slice(0, 4)}`,
} as const;

/** Search URL for the demo release on one service, never a real track id. */
export function featureDemoSearchQuery(): string {
  return `${FEATURE_DEMO_RELEASE.title} ${FEATURE_DEMO_RELEASE.artist}`;
}
