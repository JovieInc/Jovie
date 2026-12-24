import type {
  DemoPersonaRelease,
  DemoPersonaSocialLink,
  DemoPersonaTourDate,
} from '@/lib/demo-personas';
import type { ProviderKey } from '@/lib/discography/types';

/**
 * The one demo artist behind every signed-in fixture, test, PR picture and
 * judge render (JOV-17950).
 *
 * Two names, one catalog:
 * - Signed-in screens, tests, PR pictures and judges show
 *   `DEMO_ARTIST_NAME` ("Ivo Lindqvist"), so the product reads as a real,
 *   lived-in account.
 * - Public marketing pages show `PUBLIC_DEMO_ARTIST_NAME` ("Example
 *   artist") with the same covers and catalog, and no verified badge,
 *   follower count or revenue (`no-invented-customer.mjs`, ASR-033). A
 *   product shot of a signed-in screen that lands on a public page uses the
 *   public version.
 *
 * Nothing here is a real person, label or release. Covers are procedural
 * stills from `scripts/demo-artists/render-demo-covers.py`. Barcodes use the
 * GS1 restricted-circulation prefix 2 and ISRCs the unassigned `XX` country
 * code, so neither can match a real product.
 */

export const DEMO_ARTIST_NAME = 'Ivo Lindqvist';
export const PUBLIC_DEMO_ARTIST_NAME = 'Example artist';
export const DEMO_ARTIST_REMIXER_NAME = 'Aster Vale';
export const DEMO_ARTIST_LABEL = 'Harbour Tapes';

const COVER_DIR = '/img/demo-artists/ivo-lindqvist';

export const DEMO_ARTIST_AVATAR_SRC = `${COVER_DIR}/avatar.webp`;

/**
 * Covers in lead order: the blue, purple and night records first, Low Sun
 * last and never the lead.
 */
export const DEMO_ARTIST_COVERS = {
  nightFerry: `${COVER_DIR}/night-ferry.webp`,
  paperSatellites: `${COVER_DIR}/paper-satellites.webp`,
  slowWeather: `${COVER_DIR}/slow-weather.webp`,
  firstFrost: `${COVER_DIR}/first-frost.webp`,
  glassCoast: `${COVER_DIR}/glass-coast.webp`,
  harbourLights: `${COVER_DIR}/harbour-lights.webp`,
  blueHour: `${COVER_DIR}/blue-hour.webp`,
  northernLine: `${COVER_DIR}/northern-line.webp`,
  stillWater: `${COVER_DIR}/still-water.webp`,
  undertow: `${COVER_DIR}/undertow.webp`,
  afterglow: `${COVER_DIR}/afterglow.webp`,
  lowSun: `${COVER_DIR}/low-sun.webp`,
} as const;

export const DEMO_ARTIST_LEAD_COVER_SRC = DEMO_ARTIST_COVERS.nightFerry;

const DAY_MS = 86_400_000;

/** A calendar date (`YYYY-MM-DD`) `days` from today, in UTC. */
export function demoDateFromToday(days: number, now = Date.now()): string {
  return new Date(now + days * DAY_MS).toISOString().slice(0, 10);
}

/** A full ISO instant `days` from today at `hourUtc`:00 UTC. */
export function demoInstantFromToday(
  days: number,
  hourUtc: number,
  now = Date.now()
): string {
  return `${demoDateFromToday(days, now)}T${String(hourUtc).padStart(2, '0')}:00:00.000Z`;
}

const SEARCH_TERM = encodeURIComponent(DEMO_ARTIST_NAME);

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

interface ShowSeed {
  readonly id: string;
  readonly days: number;
  readonly hourUtc: number;
  readonly startTime: string;
  readonly venueName: string;
  readonly city: string;
  readonly region: string | null;
  readonly country: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly timezone: string;
  readonly title: string | null;
  readonly ticketStatus: DemoPersonaTourDate['ticketStatus'];
}

/** Four coming shows, counted from today so they never read as past. */
export function buildDemoArtistShows(now = Date.now()): DemoPersonaTourDate[] {
  const seeds: ShowSeed[] = [
    {
      id: 'ivo-gothenburg',
      days: 12,
      hourUtc: 20,
      startTime: '9:00 PM',
      venueName: 'Pustervik',
      city: 'Gothenburg',
      region: null,
      country: 'Sweden',
      latitude: 57.7,
      longitude: 11.9636,
      timezone: 'Europe/Stockholm',
      title: 'Harbour Lights release show',
      ticketStatus: 'available',
    },
    {
      id: 'ivo-copenhagen',
      days: 26,
      hourUtc: 21,
      startTime: '10:00 PM',
      venueName: 'Vega',
      city: 'Copenhagen',
      region: null,
      country: 'Denmark',
      latitude: 55.6681,
      longitude: 12.5418,
      timezone: 'Europe/Copenhagen',
      title: null,
      ticketStatus: 'available',
    },
    {
      id: 'ivo-berlin',
      days: 33,
      hourUtc: 22,
      startTime: '11:00 PM',
      venueName: 'Säälchen',
      city: 'Berlin',
      region: null,
      country: 'Germany',
      latitude: 52.5113,
      longitude: 13.4537,
      timezone: 'Europe/Berlin',
      title: null,
      ticketStatus: 'sold_out',
    },
    {
      id: 'ivo-london',
      days: 47,
      hourUtc: 20,
      startTime: '8:00 PM',
      venueName: 'Lafayette',
      city: 'London',
      region: null,
      country: 'UK',
      latitude: 51.5362,
      longitude: -0.1235,
      timezone: 'Europe/London',
      title: null,
      ticketStatus: 'available',
    },
  ];
  return seeds.map(seed => ({
    externalId: seed.id,
    title: seed.title,
    venueName: seed.venueName,
    city: seed.city,
    region: seed.region,
    country: seed.country,
    provider: 'manual',
    ticketStatus: seed.ticketStatus,
    ticketUrl:
      seed.ticketStatus === 'sold_out'
        ? null
        : `https://tickets.example.com/ivo-lindqvist/${seed.id}`,
    latitude: seed.latitude,
    longitude: seed.longitude,
    timezone: seed.timezone,
    startDate: demoInstantFromToday(seed.days, seed.hourUtc, now),
    startTime: seed.startTime,
  }));
}

export const DEMO_ARTIST_SOCIAL_LINKS: readonly DemoPersonaSocialLink[] = [
  {
    platform: 'spotify',
    platformType: 'music_streaming',
    url: `https://open.spotify.com/search/${SEARCH_TERM}`,
    displayText: 'Listen on Spotify',
    sortOrder: 1,
  },
  {
    platform: 'apple_music',
    platformType: 'music_streaming',
    url: `https://music.apple.com/us/search?term=${SEARCH_TERM}`,
    displayText: 'Listen on Apple Music',
    sortOrder: 2,
  },
  {
    platform: 'instagram',
    platformType: 'social',
    url: 'https://instagram.com/ivolindqvist.music',
    displayText: 'Instagram',
    sortOrder: 3,
  },
  {
    platform: 'tiktok',
    platformType: 'social',
    url: 'https://www.tiktok.com/@ivolindqvist.music',
    displayText: 'TikTok',
    sortOrder: 4,
  },
  {
    platform: 'youtube',
    platformType: 'video',
    url: 'https://www.youtube.com/@ivolindqvist.music',
    displayText: 'YouTube',
    sortOrder: 5,
  },
  {
    platform: 'website',
    platformType: 'website',
    url: 'https://example.com/ivo-lindqvist',
    displayText: 'Official Website',
    sortOrder: 6,
  },
];

/** One merch item, tied to the lead record. */
export const DEMO_ARTIST_MERCH = {
  id: 'ivo-night-ferry-vinyl',
  title: 'Night Ferry 12" vinyl',
  description:
    'Night Ferry and the Aster Vale remix, pressed on smoke blue vinyl.',
  priceCents: 2800,
  currency: 'USD',
  imageUrl: DEMO_ARTIST_COVERS.nightFerry,
  inventory: 140,
} as const;

/** Listeners with names and places, for audience tables and CRM rows. */
export const DEMO_ARTIST_AUDIENCE = [
  { name: 'Maya Chen', city: 'Los Angeles', country: 'US' },
  { name: 'Jonas Berg', city: 'Stockholm', country: 'SE' },
  { name: 'Priya Natarajan', city: 'London', country: 'UK' },
  { name: 'Lucas Moreau', city: 'Paris', country: 'FR' },
  { name: 'Hana Sato', city: 'Tokyo', country: 'JP' },
  { name: 'Elin Svensson', city: 'Gothenburg', country: 'SE' },
  { name: 'Mateo Ruiz', city: 'Mexico City', country: 'MX' },
  { name: 'Freya Larsen', city: 'Copenhagen', country: 'DK' },
  { name: 'Noah Fischer', city: 'Berlin', country: 'DE' },
  { name: 'Ava Thompson', city: 'Toronto', country: 'CA' },
  { name: 'Leo Rossi', city: 'Milan', country: 'IT' },
  { name: 'Zara Okafor', city: 'Lagos', country: 'NG' },
  { name: 'Sam Patel', city: 'New York', country: 'US' },
  { name: 'Ingrid Dahl', city: 'Oslo', country: 'NO' },
  { name: 'Theo Walsh', city: 'Dublin', country: 'IE' },
  { name: 'Mina Park', city: 'Seoul', country: 'KR' },
  { name: 'Oscar Nilsson', city: 'Malmö', country: 'SE' },
  { name: 'Ruby Clarke', city: 'Melbourne', country: 'AU' },
  { name: 'Felix Wagner', city: 'Vienna', country: 'AT' },
  { name: 'Iris de Vries', city: 'Amsterdam', country: 'NL' },
] as const;

/** Work on both sides of the account: Ivo's own and Jovie's. */
export const DEMO_ARTIST_TASKS = [
  {
    id: 'ivo-task-artwork',
    owner: 'artist',
    title: 'Approve the Harbour Lights cover',
    description:
      'The final crop is ready. Approve it before it goes to distributors.',
    status: 'in_progress',
    priority: 'high',
    category: 'release',
    dueInDays: 2,
  },
  {
    id: 'ivo-task-press',
    owner: 'jovie',
    title: 'Draft the Harbour Lights announcement',
    description: 'Cover the release date, the release show and the pre-save.',
    status: 'todo',
    priority: 'urgent',
    category: 'press',
    dueInDays: 1,
  },
  {
    id: 'ivo-task-presave',
    owner: 'artist',
    title: 'Schedule the Harbour Lights pre-save',
    description: null,
    status: 'todo',
    priority: 'medium',
    category: 'release',
    dueInDays: 5,
  },
  {
    id: 'ivo-task-afterglow-links',
    owner: 'jovie',
    title: 'Find the missing Afterglow links',
    description:
      'Afterglow is live on Spotify and Apple Music only. Match it on the other services.',
    status: 'in_progress',
    priority: 'medium',
    category: 'release',
    dueInDays: null,
  },
  {
    id: 'ivo-task-venue',
    owner: 'artist',
    title: 'Confirm the Pustervik set time',
    description: null,
    status: 'backlog',
    priority: 'medium',
    category: 'touring',
    dueInDays: null,
  },
  {
    id: 'ivo-task-masters',
    owner: 'artist',
    title: 'Upload the Harbour Lights masters',
    description: null,
    status: 'done',
    priority: 'high',
    category: 'release',
    dueInDays: null,
  },
  {
    id: 'ivo-task-playlists',
    owner: 'jovie',
    title: 'Pitch Night Ferry to late-night playlists',
    description: null,
    status: 'cancelled',
    priority: 'none',
    category: 'press',
    dueInDays: null,
  },
  {
    id: 'ivo-task-vinyl',
    owner: 'artist',
    title: 'Reply to fans about the Night Ferry vinyl',
    description: null,
    status: 'todo',
    priority: 'low',
    category: 'fan-relations',
    dueInDays: null,
  },
] as const;
