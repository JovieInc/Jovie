/**
 * The homepage hero's product, filled with the demo artist (JOV-17979).
 *
 * The rows, the open release and the artist page all come from the demo
 * artist's procedural covers (`public/img/demo-artists/ivo-lindqvist/`,
 * `data/demoArtists.ts`): no real person, label or release. The visible
 * name is "Example creator": the no-invented-customer guard needs "example"
 * in it, and the ICP language guard keeps segment words off `/`. No
 * counts of fans, plays or money: only the release states a catalog shows.
 * Switch to the shared demo fixture when JOV-17950 lands.
 */

import { DEMO_ARTIST_IVO_LINDQVIST } from '@/data/demoArtists';

export type HomepageHeroReleaseStatus = 'live' | 'scheduled';

export interface HomepageHeroRelease {
  readonly title: string;
  readonly kind: string;
  readonly status: HomepageHeroReleaseStatus;
  readonly date: string;
  readonly src: string;
}

const COVERS = new Map(
  DEMO_ARTIST_IVO_LINDQVIST.releases.map(release => [
    release.title,
    release.src,
  ])
);

function cover(title: string): string {
  const src = COVERS.get(title);
  if (!src) throw new Error(`No demo cover for ${title}`);
  return src;
}

const release = (
  title: string,
  kind: string,
  status: HomepageHeroReleaseStatus,
  date: string
): HomepageHeroRelease => ({ title, kind, status, date, src: cover(title) });

/** The catalog in the Work table, newest first; the first row is open. */
export const HOMEPAGE_HERO_RELEASES: readonly HomepageHeroRelease[] = [
  release('Slow Weather', 'Single', 'live', '12 Dec'),
  release('Night Ferry', 'EP, 5 songs', 'live', '30 Oct'),
  release('Glass Coast', 'Single', 'live', '8 Aug'),
  release('First Frost', 'Single', 'scheduled', '16 Jan'),
  release('Paper Satellites', 'Album, 11 songs', 'live', '2 May'),
  release('Low Sun', 'Remix', 'live', '14 Mar'),
];

/** The release open in the panel and leading the artist page. */
export const HOMEPAGE_HERO_OPEN_RELEASE = HOMEPAGE_HERO_RELEASES[0];

/** Visible strings inside the hero's product (desktop app and phone page). */
export const HOMEPAGE_HERO_PRODUCT = {
  artist: {
    name: 'Example creator',
    headerSrc: cover('Paper Satellites'),
  },
  nav: ['Home', 'Work', 'Tasks', 'Audience', 'Calendar', 'Profile'],
  activeNav: 'Work',
  workTitle: 'Work',
  columns: {
    title: 'Title',
    kind: 'Type',
    status: 'Status',
    date: 'Date',
  },
  status: { live: 'Live', scheduled: 'Scheduled' },
  panel: {
    subtitle: 'Out now on 9 services',
    rows: [
      { label: 'Services', value: '9 of 9' },
      { label: 'Links', value: 'Checked today' },
      { label: 'Page', value: 'Live' },
      { label: 'Credits', value: 'Complete' },
      { label: 'Lyrics', value: 'Added' },
      { label: 'Next', value: 'Pitch the remix' },
    ],
  },
  page: {
    tabs: ['Home', 'Work', 'Shows', 'About'],
    activeTab: 'Home',
    /** Releases the phone lists under the tabs; the last one fades out. */
    releaseCount: 4,
  },
} as const;
