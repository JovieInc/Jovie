import {
  DEMO_ARTIST_COVERS,
  DEMO_ARTIST_LABEL,
  DEMO_ARTIST_NAME,
  DEMO_ARTIST_REMIXER_NAME,
  demoDateFromToday,
} from '@/lib/demo-artist';
import type { DemoPersonaRelease } from '@/lib/demo-personas';
import type { ProviderKey } from '@/lib/discography/types';

/**
 * The signed-in demo artist's catalog (JOV-17950); identity, covers and
 * dates live in `lib/demo-artist.ts`.
 */

function providerUrls(
  title: string,
  keys: readonly ProviderKey[]
): Readonly<Partial<Record<ProviderKey, string>>> {
  const term = encodeURIComponent(`${title} ${DEMO_ARTIST_NAME}`);
  const plus = `${title} ${DEMO_ARTIST_NAME}`.replace(/\s+/g, '+');
  const all: Partial<Record<ProviderKey, string>> = {
    spotify: `https://open.spotify.com/search/${term}`,
    apple_music: `https://music.apple.com/us/search?term=${term}`,
    youtube_music: `https://music.youtube.com/search?q=${encodeURIComponent(plus)}`,
    amazon_music: `https://music.amazon.com/search/${term}`,
    tidal: `https://listen.tidal.com/search?q=${term}`,
    deezer: `https://www.deezer.com/search/${term}`,
    soundcloud: `https://soundcloud.com/search?q=${term}`,
    bandcamp: `https://bandcamp.com/search?q=${term}`,
  };
  return Object.fromEntries(keys.map(key => [key, all[key]]));
}

const ALL_SERVICES: readonly ProviderKey[] = [
  'spotify',
  'apple_music',
  'youtube_music',
  'amazon_music',
  'tidal',
  'deezer',
  'soundcloud',
  'bandcamp',
];

const PRESAVE_SERVICES: readonly ProviderKey[] = ['spotify', 'apple_music'];

/** Who made the record, for credit lines and release pages. */
export interface DemoArtistCredit {
  readonly name: string;
  readonly role:
    | 'main_artist'
    | 'remixer'
    | 'producer'
    | 'mix_engineer'
    | 'mastering_engineer';
}

const IVO_CREDITS: readonly DemoArtistCredit[] = [
  { name: DEMO_ARTIST_NAME, role: 'main_artist' },
  { name: DEMO_ARTIST_NAME, role: 'producer' },
  { name: 'Mira Holm', role: 'mix_engineer' },
  { name: 'Jonas Ek', role: 'mastering_engineer' },
];

interface ReleaseSeed {
  readonly id: string;
  readonly title: string;
  readonly releaseType: DemoPersonaRelease['releaseType'];
  readonly status: NonNullable<DemoPersonaRelease['status']>;
  readonly releaseDate: string;
  readonly artworkUrl: string;
  readonly tracks: readonly (readonly [
    title: string,
    seconds: number,
    trackNumber?: number,
  ])[];
  /** Full track count when the fixture lists only part of the record. */
  readonly totalTracks?: number;
  readonly totalDurationSeconds?: number;
  readonly services: readonly ProviderKey[];
  readonly genres: readonly string[];
  readonly popularity: number;
  readonly artistNames?: readonly string[];
  readonly credits?: readonly DemoArtistCredit[];
  readonly attention?: string;
  readonly metadata?: Record<string, unknown>;
  readonly isrcYear: string;
}

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function buildRelease(seed: ReleaseSeed, index: number): DemoPersonaRelease {
  const serial = String(index + 1).padStart(2, '0');
  const tracks = seed.tracks.map(([title, seconds, number], trackIndex) => {
    const trackNumber = number ?? trackIndex + 1;
    return {
      title,
      slug: slugify(title),
      trackNumber,
      discNumber: 1,
      durationMs: seconds * 1000,
      isrc: `XXIVL${seed.isrcYear}${serial}${String(trackNumber).padStart(3, '0')}`,
    };
  });
  return {
    id: seed.id,
    title: seed.title,
    slug: slugify(seed.title),
    releaseType: seed.releaseType,
    status: seed.status,
    releaseDate: seed.releaseDate,
    artworkUrl: seed.artworkUrl,
    totalTracks: seed.totalTracks ?? tracks.length,
    totalDurationMs:
      (seed.totalDurationSeconds ?? 0) * 1000 ||
      tracks.reduce((sum, track) => sum + track.durationMs, 0),
    upc:
      seed.releaseType === 'music_video' ? undefined : `20041830${serial}115`,
    label: DEMO_ARTIST_LABEL,
    spotifyPopularity: seed.popularity,
    artistNames: seed.artistNames ?? [DEMO_ARTIST_NAME],
    genres: seed.genres,
    primaryIsrc: tracks[0]?.isrc ?? '',
    providerUrls:
      seed.releaseType === 'music_video'
        ? {
            youtube:
              'https://www.youtube.com/results?search_query=Night+Ferry+Ivo+Lindqvist',
          }
        : providerUrls(seed.title, seed.services),
    tracks: seed.releaseType === 'music_video' ? undefined : tracks,
    credits: seed.credits ?? IVO_CREDITS,
    attention: seed.attention,
    metadata: seed.metadata,
  };
}

/**
 * Fourteen records across singles, an EP, an album, a remix and a video, in
 * mixed states. Glass Coast lists six of its twelve tracks, as a partly
 * synced album does. Night Ferry leads; Low Sun closes the catalog.
 */
export function buildDemoArtistReleases(
  now = Date.now()
): DemoPersonaRelease[] {
  const seeds: ReleaseSeed[] = [
    {
      id: 'ivo-night-ferry',
      title: 'Night Ferry',
      releaseType: 'single',
      status: 'released',
      releaseDate: demoDateFromToday(-24, now),
      artworkUrl: DEMO_ARTIST_COVERS.nightFerry,
      tracks: [['Night Ferry', 236]],
      services: ALL_SERVICES,
      genres: ['Melodic House', 'Electronic'],
      popularity: 58,
      isrcYear: '26',
    },
    {
      id: 'ivo-night-ferry-remix',
      title: `Night Ferry (${DEMO_ARTIST_REMIXER_NAME} Remix)`,
      releaseType: 'single',
      status: 'released',
      releaseDate: demoDateFromToday(-10, now),
      artworkUrl: DEMO_ARTIST_COVERS.nightFerry,
      tracks: [[`Night Ferry (${DEMO_ARTIST_REMIXER_NAME} Remix)`, 312]],
      services: ALL_SERVICES,
      genres: ['Melodic House', 'Techno'],
      popularity: 44,
      artistNames: [DEMO_ARTIST_NAME, DEMO_ARTIST_REMIXER_NAME],
      credits: [
        { name: DEMO_ARTIST_NAME, role: 'main_artist' },
        { name: DEMO_ARTIST_REMIXER_NAME, role: 'remixer' },
        { name: 'Jonas Ek', role: 'mastering_engineer' },
      ],
      isrcYear: '26',
    },
    {
      id: 'ivo-night-ferry-video',
      title: 'Night Ferry (Official Video)',
      releaseType: 'music_video',
      status: 'released',
      releaseDate: demoDateFromToday(-20, now),
      artworkUrl: '/images/demo/artwork-video.jpg',
      tracks: [['Night Ferry (Official Video)', 236]],
      services: [],
      genres: ['Melodic House'],
      popularity: 0,
      metadata: {
        youtubeThumbnailUrl: '/images/demo/artwork-video.jpg',
        youtubeChannelName: DEMO_ARTIST_NAME,
        duration: 236,
      },
      isrcYear: '26',
    },
    {
      id: 'ivo-harbour-lights',
      title: 'Harbour Lights',
      releaseType: 'single',
      status: 'scheduled',
      releaseDate: demoDateFromToday(18, now),
      artworkUrl: DEMO_ARTIST_COVERS.harbourLights,
      tracks: [['Harbour Lights', 248]],
      services: PRESAVE_SERVICES,
      genres: ['Melodic House', 'Ambient'],
      popularity: 0,
      isrcYear: '27',
    },
    {
      id: 'ivo-undertow',
      title: 'Undertow',
      releaseType: 'single',
      status: 'draft',
      releaseDate: demoDateFromToday(52, now),
      artworkUrl: DEMO_ARTIST_COVERS.undertow,
      tracks: [['Undertow', 221]],
      services: [],
      genres: ['Electronic', 'Ambient'],
      popularity: 0,
      isrcYear: '27',
    },
    {
      id: 'ivo-paper-satellites',
      title: 'Paper Satellites',
      releaseType: 'ep',
      status: 'released',
      releaseDate: '2026-09-11',
      artworkUrl: DEMO_ARTIST_COVERS.paperSatellites,
      tracks: [
        ['Paper Satellites', 254],
        ['Orbit Lines', 231],
        ['Signal Over Water', 268],
        ['Long Exposure', 242],
        ['Quiet Relay', 219],
      ],
      services: ALL_SERVICES,
      genres: ['Ambient', 'Electronic'],
      popularity: 52,
      isrcYear: '26',
    },
    {
      id: 'ivo-afterglow',
      title: 'Afterglow',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2026-07-24',
      artworkUrl: DEMO_ARTIST_COVERS.afterglow,
      tracks: [['Afterglow', 227]],
      services: ['spotify', 'apple_music'],
      genres: ['Melodic House'],
      popularity: 39,
      attention: 'Missing on YouTube Music, Amazon Music, Tidal and Deezer',
      isrcYear: '26',
    },
    {
      id: 'ivo-slow-weather',
      title: 'Slow Weather',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2026-05-15',
      artworkUrl: DEMO_ARTIST_COVERS.slowWeather,
      tracks: [['Slow Weather', 244]],
      services: ALL_SERVICES,
      genres: ['Melodic House', 'Ambient'],
      popularity: 47,
      isrcYear: '26',
    },
    {
      id: 'ivo-first-frost',
      title: 'First Frost',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2026-01-23',
      artworkUrl: DEMO_ARTIST_COVERS.firstFrost,
      tracks: [['First Frost', 233]],
      services: ALL_SERVICES,
      genres: ['Ambient'],
      popularity: 41,
      isrcYear: '26',
    },
    {
      id: 'ivo-glass-coast',
      title: 'Glass Coast',
      releaseType: 'album',
      status: 'released',
      releaseDate: '2025-09-19',
      artworkUrl: DEMO_ARTIST_COVERS.glassCoast,
      tracks: [
        ['Glass Coast', 259, 1],
        ['Breakwater', 241, 2],
        ['Low Tide Radio', 233, 3],
        ['Ferry Terminal, 4 AM', 262, 7],
        ['Salt and Sodium', 228, 9],
        ['Lighthouse Keeper', 274, 11],
      ],
      totalTracks: 12,
      totalDurationSeconds: 2_946,
      services: ALL_SERVICES,
      genres: ['Melodic House'],
      popularity: 43,
      isrcYear: '25',
    },
    {
      id: 'ivo-blue-hour',
      title: 'Blue Hour',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2025-05-30',
      artworkUrl: DEMO_ARTIST_COVERS.blueHour,
      tracks: [['Blue Hour', 238]],
      services: ALL_SERVICES,
      genres: ['Electronic'],
      popularity: 38,
      isrcYear: '25',
    },
    {
      id: 'ivo-still-water',
      title: 'Still Water',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2025-02-14',
      artworkUrl: DEMO_ARTIST_COVERS.stillWater,
      tracks: [['Still Water', 251]],
      services: ALL_SERVICES,
      genres: ['Ambient'],
      popularity: 35,
      isrcYear: '25',
    },
    {
      id: 'ivo-northern-line',
      title: 'Northern Line',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2024-10-04',
      artworkUrl: DEMO_ARTIST_COVERS.northernLine,
      tracks: [['Northern Line', 226]],
      services: ALL_SERVICES,
      genres: ['Electronic'],
      popularity: 33,
      isrcYear: '24',
    },
    {
      id: 'ivo-low-sun',
      title: 'Low Sun',
      releaseType: 'single',
      status: 'released',
      releaseDate: '2024-03-08',
      artworkUrl: DEMO_ARTIST_COVERS.lowSun,
      tracks: [['Low Sun', 221]],
      services: ALL_SERVICES,
      genres: ['Melodic House', 'Ambient'],
      popularity: 30,
      isrcYear: '24',
    },
  ];
  return seeds.map(buildRelease);
}
