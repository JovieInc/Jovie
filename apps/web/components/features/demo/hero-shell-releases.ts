/**
 * Full Tim White library for the homepage hero capture (`/dev/hero-shell`).
 *
 * Titles and release dates come from the public catalog (MusicBrainz fixture
 * `lib/dsp-enrichment/providers/fixtures/tim-white-musicbrainz.json`) and the
 * canonical founder persona. Artwork is only ever an existing, uncropped file
 * from `/img/releases`; releases without art render the product's own
 * placeholder rather than borrowed or invented art.
 */

import { FOUNDER_DEMO_PERSONA } from '@/lib/demo-personas';
import type { ProviderKey, ReleaseViewModel } from '@/lib/discography/types';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import {
  DEMO_PROVIDER_CONFIG,
  FOUNDER_DEMO_RELEASE_VIEW_MODELS,
} from './mock-release-data';

/**
 * Founder rule: artist song ratings are private. Songs the founder rated
 * "never push" must never appear in marketing, demos or emails. No repo flag
 * exists for this yet, so the denylist lives here and a test enforces it.
 */
export const HERO_SHELL_TITLE_DENYLIST: readonly string[] = ['Seaside Heights'];

const PROFILE_ID = 'demo-founder-profile';
const ART = '/img/releases';

const PROVIDER_SEARCH: ReadonlyArray<
  readonly [ProviderKey, (q: string) => string]
> = [
  ['spotify', q => `https://open.spotify.com/search/${q}`],
  ['apple_music', q => `https://music.apple.com/us/search?term=${q}`],
  ['youtube_music', q => `https://music.youtube.com/search?q=${q}`],
];

interface CatalogEntry {
  readonly slug: string;
  readonly title: string;
  readonly releaseDate: string;
  readonly artworkUrl?: string;
  readonly weeklyStreams: number;
  readonly durationMs: number;
  readonly artistNames?: readonly string[];
}

// Real public singles (MusicBrainz, artwork from the DSP cover), newest first.
// Releases with no real artwork are left out of the capture. Durations and
// weekly numbers are demo placeholders. Seaside Heights is deliberately absent
// (private catalog rating: never used in marketing).
const CATALOG: readonly CatalogEntry[] = [
  {
    slug: 'take-me-over-austin-leeds-remix',
    title: 'Take Me Over (Austin Leeds Remix)',
    releaseDate: '2024-05-10',
    artworkUrl: `${ART}/take-me-over-remix.webp`,
    weeklyStreams: 184,
    durationMs: 196000,
  },
  {
    slug: 'tomorrow-sounds',
    title: 'Tomorrow Sounds',
    releaseDate: '2020-04-03',
    artworkUrl: `${ART}/tomorrow-sounds.jpg`,
    weeklyStreams: 149,
    durationMs: 189000,
  },
  {
    slug: 'supernova-girl',
    title: 'Supernova Girl',
    releaseDate: '2020-03-06',
    artworkUrl: `${ART}/supernova-girl.webp`,
    weeklyStreams: 52,
    durationMs: 154000,
  },
  {
    slug: 'doge-to-mars',
    title: 'Doge (To Mars)',
    releaseDate: '2020-02-19',
    artworkUrl: `${ART}/doge-to-mars.webp`,
    weeklyStreams: 73,
    durationMs: 178000,
  },
  {
    slug: 'this-is-love',
    title: 'This Is Love',
    releaseDate: '2020-01-31',
    artworkUrl: `${ART}/this-is-love.webp`,
    weeklyStreams: 27,
    durationMs: 183000,
  },
  {
    slug: 'wheels-up',
    title: 'Wheels Up',
    releaseDate: '2018-04-27',
    artworkUrl: `${ART}/wheels-up.webp`,
    artistNames: ['Lynx', 'Tim White'],
    weeklyStreams: 38,
    durationMs: 207000,
  },
  {
    slug: 'love-dont-let-me-down',
    title: "Love Don't Let Me Down",
    releaseDate: '2018-01-12',
    artworkUrl: `${ART}/love-dont-let-me-down.webp`,
    weeklyStreams: 14,
    durationMs: 205000,
  },
  {
    slug: 'songs-about-you',
    title: 'Songs About You',
    releaseDate: '2017-06-16',
    artworkUrl: `${ART}/songs-about-you.webp`,
    weeklyStreams: 9,
    durationMs: 198000,
  },
  {
    slug: 'revival',
    title: 'Revival',
    releaseDate: '2016-09-12',
    artworkUrl: `${ART}/revival.webp`,
    artistNames: ['Tom Fall', 'Tim White'],
    weeklyStreams: 6,
    durationMs: 214000,
  },
  {
    slug: 'save-the-night',
    title: 'Save the Night',
    releaseDate: '2015-08-18',
    artworkUrl: `${ART}/save-the-night.webp`,
    weeklyStreams: 5,
    durationMs: 203000,
  },
];

function catalogRelease(entry: CatalogEntry): ReleaseViewModel {
  const query = encodeURIComponent(`${entry.title} Tim White`);
  return {
    profileId: PROFILE_ID,
    id: `tim-${entry.slug}`,
    title: entry.title,
    artistNames: [...(entry.artistNames ?? ['Tim White'])],
    releaseDate: entry.releaseDate,
    status: 'released',
    artworkUrl: entry.artworkUrl,
    slug: entry.slug,
    smartLinkPath: `/${TIM_WHITE_PROFILE.handle}/${entry.slug}`,
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    totalDurationMs: entry.durationMs,
    genres: ['Electronic', 'Dance'],
    weeklyStreams: entry.weeklyStreams,
    providers: PROVIDER_SEARCH.map(([key, url], index) => ({
      key,
      url: url(query),
      source: 'ingested' as const,
      updatedAt: '2026-02-01T00:00:00Z',
      label: DEMO_PROVIDER_CONFIG[key].label,
      path: `/${FOUNDER_DEMO_PERSONA.profile.handle}/${entry.slug}`,
      isPrimary: index < 3,
    })),
  };
}

const PERSONA_WEEKLY_STREAMS = [243, 96, 61];

/**
 * Types shown: single, remix (a single), music video. Never Say a Word is the
 * persona's music video. EPs are intentionally absent: the catalog fixture has
 * no verified track lists for them.
 */
export const HERO_SHELL_RELEASES: readonly ReleaseViewModel[] = [
  ...FOUNDER_DEMO_RELEASE_VIEW_MODELS.map((release, index) => ({
    ...release,
    weeklyStreams: PERSONA_WEEKLY_STREAMS[index] ?? null,
  })),
  ...CATALOG.map(catalogRelease),
].sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));

/** The release whose right rail is open before any hover. */
export const HERO_SHELL_INITIAL_RELEASE_ID = 'tim-the-deep-end';
