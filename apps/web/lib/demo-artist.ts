import type {
  DemoPersonaSocialLink,
  DemoPersonaTourDate,
} from '@/lib/demo-personas';

/**
 * The one demo artist behind every signed-in fixture, test, PR picture and
 * judge render (JOV-17950).
 *
 * Two names, one catalog:
 * - Signed-in screens, tests, PR pictures and judges show
 *   `DEMO_ARTIST_NAME` ("Ivo Lindqvist"), so the product reads as a real,
 *   lived-in account.
 * - Public marketing pages show `PUBLIC_DEMO_ARTIST_NAME` ("Example
 *   creator", the homepage slot's label; the ICP language invariant keeps
 *   new marketing copy on "creator") with the same covers and catalog, and
 *   no verified badge, follower count or revenue
 *   (`no-invented-customer.mjs`, ASR-033). A product shot of a signed-in
 *   screen that lands on a public page uses the public version.
 *
 * Nothing here is a real person, label or release. Covers are procedural
 * stills from `scripts/demo-artists/render-demo-covers.py`. Barcodes use the
 * GS1 restricted-circulation prefix 2 and ISRCs the unassigned `XX` country
 * code, so neither can match a real product.
 */

export const DEMO_ARTIST_NAME = 'Ivo Lindqvist';
export const PUBLIC_DEMO_ARTIST_NAME = 'Example creator';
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

/** What a public page may show of the demo artist: label, avatar, lead cover. */
export const PUBLIC_DEMO_ARTIST_FACE = {
  name: PUBLIC_DEMO_ARTIST_NAME,
  avatarSrc: DEMO_ARTIST_AVATAR_SRC,
  leadCoverSrc: DEMO_ARTIST_LEAD_COVER_SRC,
} as const;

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
    category: 'release',
  },
  {
    id: 'ivo-task-press',
    owner: 'jovie',
    title: 'Draft the Harbour Lights announcement',
    description: 'Cover the release date, the release show and the pre-save.',
    category: 'press',
  },
  {
    id: 'ivo-task-presave',
    owner: 'artist',
    title: 'Schedule the Harbour Lights pre-save',
    description: null,
    category: 'release',
  },
  {
    id: 'ivo-task-afterglow-links',
    owner: 'jovie',
    title: 'Find the missing Afterglow links',
    description:
      'Afterglow is live on Spotify and Apple Music only. Match it on the other services.',
    category: 'release',
  },
  {
    id: 'ivo-task-venue',
    owner: 'artist',
    title: 'Confirm the Pustervik set time',
    description: null,
    category: 'touring',
  },
  {
    id: 'ivo-task-masters',
    owner: 'artist',
    title: 'Upload the Harbour Lights masters',
    description: null,
    category: 'release',
  },
  {
    id: 'ivo-task-playlists',
    owner: 'jovie',
    title: 'Pitch Night Ferry to late-night playlists',
    description: null,
    category: 'press',
  },
  {
    id: 'ivo-task-vinyl',
    owner: 'artist',
    title: 'Reply to fans about the Night Ferry vinyl',
    description: null,
    category: 'fan-relations',
  },
] as const;
