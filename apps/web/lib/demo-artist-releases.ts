/**
 * The demo artist's catalog (JOV-17950): 13 releases across singles, an EP,
 * an album, a remix and a video, in live, scheduled, draft and
 * needs-attention states. Low Sun is warm and quiet, so it is listed last.
 */
import type { ProviderKey } from '@/lib/discography/types';
import type {
  DemoPersonaCredit,
  DemoPersonaRelease,
  DemoPersonaReleaseStatus,
  DemoPersonaTrack,
} from './demo-personas';

export const IVO_ART = '/img/demo-artists/ivo-lindqvist';
export const IVO_NAME = 'Ivo Lindqvist';

/**
 * The demo artist's handle, on screen and in demo routes. It must stay in
 * `RESERVED_USERNAMES`, so a public shot never shows an address someone else
 * could own.
 */
export const DEMO_ARTIST_PUBLIC_HANDLE = 'artist';

/**
 * The demo artist's covers, lead first. Low Sun is warm and quiet, so it is
 * never the lead (JOV-17950).
 */
export const DEMO_ARTIST_COVERS = {
  nightFerry: `${IVO_ART}/night-ferry.webp`,
  paperSatellites: `${IVO_ART}/paper-satellites.webp`,
  slowWeather: `${IVO_ART}/rainy-window.webp`,
  firstFrost: `${IVO_ART}/first-frost.webp`,
  glassCoast: `${IVO_ART}/glass-coast.webp`,
  lowSun: `${IVO_ART}/low-sun.webp`,
} as const;

export function demoArtistColourCover(
  cover: keyof typeof DEMO_ARTIST_COVERS,
  colour: 'blue' | 'pink' | 'purple'
): string {
  return DEMO_ARTIST_COVERS[cover].replace(
    `${IVO_ART}/`,
    `${IVO_ART}/covers/${colour}/`
  );
}

export const DEMO_ARTIST_VIDEO_STILL = '/images/demo/artwork-video.jpg';

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD`, counted in whole days from today (UTC). */
export function demoDateFromToday(days: number, now = Date.now()): string {
  return new Date(now + days * DAY_MS).toISOString().slice(0, 10);
}

const FRIDAY = 5;

/**
 * A release date counted from today, moved forward to the next Friday (UTC),
 * so counted releases land on the global release day.
 */
export function demoReleaseDateFromToday(
  days: number,
  now = Date.now()
): string {
  const counted = new Date(now + days * DAY_MS);
  const daysToFriday = (FRIDAY - counted.getUTCDay() + 7) % 7;
  return demoDateFromToday(days + daysToFriday, now);
}

function searchUrls(
  query: string,
  providers: readonly ProviderKey[]
): Partial<Record<ProviderKey, string>> {
  const encoded = encodeURIComponent(`${query} ${IVO_NAME}`);
  const plus = `${query} ${IVO_NAME}`.split(' ').join('+');
  const templates: Partial<Record<ProviderKey, string>> = {
    spotify: `https://open.spotify.com/search/${encoded}`,
    apple_music: `https://music.apple.com/us/search?term=${encoded}`,
    youtube_music: `https://music.youtube.com/search?q=${plus}`,
    amazon_music: `https://music.amazon.com/search/${encoded}`,
    tidal: `https://listen.tidal.com/search?q=${encoded}`,
    deezer: `https://www.deezer.com/search/${encoded}`,
    soundcloud: `https://soundcloud.com/search?q=${encoded}`,
    bandcamp: `https://bandcamp.com/search?q=${encoded}`,
    youtube: `https://www.youtube.com/results?search_query=${plus}`,
  };
  return Object.fromEntries(
    providers.map(provider => [provider, templates[provider]])
  );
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

const IVO_CREDITS: readonly DemoPersonaCredit[] = [
  { role: 'producer', name: IVO_NAME },
  { role: 'composer', name: IVO_NAME },
  { role: 'mix_engineer', name: 'Saga Holm' },
  { role: 'mastering_engineer', name: 'Teo Marsh' },
];

function single({
  id,
  title,
  slug,
  releaseDate,
  artworkUrl,
  durationMs,
  serial,
  status = 'released',
  needsAttention,
  artistNames = [IVO_NAME],
  genres = ['Electronic', 'Ambient'],
  providers = ALL_SERVICES,
  popularity,
}: {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly releaseDate: string;
  readonly artworkUrl: string;
  readonly durationMs: number;
  readonly serial: string;
  readonly status?: DemoPersonaReleaseStatus;
  readonly needsAttention?: string;
  readonly artistNames?: readonly string[];
  readonly genres?: readonly string[];
  readonly providers?: readonly ProviderKey[];
  readonly popularity: number;
}): DemoPersonaRelease {
  const isrc = `SEJVL26${serial}`;
  return {
    id,
    title,
    slug,
    releaseType: 'single',
    releaseDate,
    status,
    needsAttention,
    artworkUrl,
    totalTracks: 1,
    totalDurationMs: durationMs,
    upc: needsAttention ? undefined : `20041830${serial}0`,
    label: 'Night Ferry Records',
    spotifyPopularity: status === 'released' ? popularity : 0,
    artistNames,
    genres,
    primaryIsrc: isrc,
    providerUrls: status === 'released' ? searchUrls(title, providers) : {},
    credits: IVO_CREDITS,
    tracks: [
      {
        title,
        slug,
        trackNumber: 1,
        discNumber: 1,
        durationMs,
        isrc,
      },
    ],
  };
}

const SLOW_WEATHER_TRACKS: readonly DemoPersonaTrack[] = [
  ['Slow Weather', 1, 243000],
  ['Paper Lanterns', 2, 228000],
  ['Kestrel', 3, 251000],
  ['Southbound at Dawn', 9, 236000],
  ['Glass Coast (Album Version)', 11, 262000],
  ['Last Ferry Home', 13, 284000],
].map(([title, trackNumber, durationMs]) => ({
  title: title as string,
  slug: String(title).toLowerCase().replace(/[()]/g, '').replace(/\s+/g, '-'),
  trackNumber: trackNumber as number,
  discNumber: 1,
  durationMs: durationMs as number,
  isrc: `SEJVL2609${String(trackNumber).padStart(3, '0')}`,
}));

export const DEMO_ARTIST_RELEASES: readonly DemoPersonaRelease[] = [
  single({
    id: 'ivo-night-ferry',
    title: 'Night Ferry',
    slug: 'night-ferry',
    releaseDate: '2026-12-12',
    artworkUrl: DEMO_ARTIST_COVERS.nightFerry,
    durationMs: 247000,
    serial: '1212',
    popularity: 61,
  }),
  single({
    id: 'ivo-paper-satellites',
    title: 'Paper Satellites',
    slug: 'paper-satellites',
    releaseDate: demoReleaseDateFromToday(18),
    artworkUrl: DEMO_ARTIST_COVERS.paperSatellites,
    durationMs: 232000,
    serial: '0115',
    status: 'scheduled',
    popularity: 0,
  }),
  single({
    id: 'ivo-glass-coast-harbour-lights-remix',
    title: 'Glass Coast (Harbour Lights Remix)',
    slug: 'glass-coast-harbour-lights-remix',
    releaseDate: '2026-11-28',
    artworkUrl: DEMO_ARTIST_COVERS.glassCoast,
    durationMs: 318000,
    serial: '1128',
    artistNames: [IVO_NAME, 'Harbour Lights'],
    genres: ['Melodic House', 'Electronic'],
    popularity: 47,
  }),
  {
    id: 'ivo-night-ferry-video',
    title: 'Night Ferry (Official Video)',
    slug: 'night-ferry-official-video',
    releaseType: 'music_video',
    releaseDate: '2026-12-12',
    status: 'released',
    artworkUrl: DEMO_ARTIST_VIDEO_STILL,
    totalTracks: 0,
    totalDurationMs: 247000,
    label: 'Night Ferry Records',
    spotifyPopularity: 0,
    artistNames: [IVO_NAME],
    genres: ['Electronic', 'Ambient'],
    primaryIsrc: '',
    providerUrls: searchUrls('Night Ferry Official Video', ['youtube']),
    credits: [
      { role: 'other', name: 'Elin Varga' },
      { role: 'producer', name: IVO_NAME },
    ],
    metadata: {
      youtubeVideoId: 'demo-night-ferry',
      youtubeThumbnailUrl: DEMO_ARTIST_VIDEO_STILL,
      youtubeChannelName: IVO_NAME,
      duration: 247,
    },
  },
  {
    id: 'calvin-96-months',
    title: 'Slow Weather',
    slug: 'slow-weather',
    releaseType: 'album',
    releaseDate: '2026-09-12',
    status: 'released',
    artworkUrl: DEMO_ARTIST_COVERS.slowWeather,
    totalTracks: 18,
    totalDurationMs: 4_380_000,
    upc: '2004183091200',
    label: 'Night Ferry Records',
    spotifyPopularity: 58,
    artistNames: [IVO_NAME],
    genres: ['Electronic', 'Ambient'],
    primaryIsrc: 'SEJVL2609001',
    providerUrls: searchUrls('Slow Weather', ALL_SERVICES),
    credits: [...IVO_CREDITS, { role: 'featured_artist', name: 'Saga Holm' }],
    tracks: SLOW_WEATHER_TRACKS,
  },
  single({
    id: 'ivo-slow-weather-acoustic',
    title: 'Slow Weather (Acoustic)',
    slug: 'slow-weather-acoustic',
    releaseDate: '2026-10-16',
    artworkUrl: DEMO_ARTIST_COVERS.slowWeather,
    durationMs: 221000,
    serial: '1016',
    genres: ['Ambient', 'Acoustic'],
    popularity: 39,
  }),
  {
    id: 'ivo-glass-coast-ep',
    title: 'Glass Coast',
    slug: 'glass-coast',
    releaseType: 'ep',
    releaseDate: '2026-06-19',
    status: 'released',
    artworkUrl: DEMO_ARTIST_COVERS.glassCoast,
    totalTracks: 5,
    totalDurationMs: 1_206_000,
    upc: '2004183061900',
    label: 'Night Ferry Records',
    spotifyPopularity: 52,
    artistNames: [IVO_NAME],
    genres: ['Melodic House', 'Electronic'],
    primaryIsrc: 'SEJVL2606001',
    providerUrls: searchUrls('Glass Coast', ALL_SERVICES),
    credits: IVO_CREDITS,
    tracks: [
      ['Glass Coast', 252000],
      ['Undertow', 238000],
      ['Blue Hour Signal', 244000],
      ['Saltwater Radio', 231000],
      ['Lighthouse Keeper', 241000],
    ].map(([title, durationMs], index) => ({
      title: title as string,
      slug: String(title).toLowerCase().replace(/\s+/g, '-'),
      trackNumber: index + 1,
      discNumber: 1,
      durationMs: durationMs as number,
      isrc: `SEJVL2606${String(index + 1).padStart(3, '0')}`,
    })),
  },
  single({
    id: 'ivo-glass-coast-extended',
    title: 'Glass Coast (Extended Mix)',
    slug: 'glass-coast-extended-mix',
    releaseDate: '2026-07-17',
    artworkUrl: DEMO_ARTIST_COVERS.glassCoast,
    durationMs: 391000,
    serial: '0717',
    genres: ['Melodic House', 'Electronic'],
    popularity: 44,
  }),
  single({
    id: 'ivo-first-frost',
    title: 'First Frost',
    slug: 'first-frost',
    releaseDate: '2026-02-06',
    artworkUrl: DEMO_ARTIST_COVERS.firstFrost,
    durationMs: 226000,
    serial: '0206',
    popularity: 49,
  }),
  single({
    id: 'ivo-north-window',
    title: 'North Window',
    slug: 'north-window',
    releaseDate: '2025-11-21',
    artworkUrl: DEMO_ARTIST_COVERS.firstFrost,
    durationMs: 214000,
    serial: '1121',
    popularity: 41,
  }),
  single({
    id: 'ivo-harbour-static',
    title: 'Harbour Static',
    slug: 'harbour-static',
    releaseDate: demoReleaseDateFromToday(46),
    artworkUrl: DEMO_ARTIST_COVERS.paperSatellites,
    durationMs: 239000,
    serial: '0207',
    status: 'draft',
    popularity: 0,
  }),
  single({
    id: 'ivo-tidewater',
    title: 'Tidewater',
    slug: 'tidewater',
    releaseDate: demoReleaseDateFromToday(74),
    artworkUrl: DEMO_ARTIST_COVERS.glassCoast,
    durationMs: 256000,
    serial: '0307',
    status: 'draft',
    popularity: 0,
  }),
  single({
    id: 'ivo-low-sun',
    title: 'Low Sun',
    slug: 'low-sun',
    releaseDate: '2025-08-15',
    artworkUrl: DEMO_ARTIST_COVERS.lowSun,
    durationMs: 221000,
    serial: '0815',
    needsAttention: 'Missing UPC, and Apple Music has not matched it yet',
    providers: ['spotify', 'youtube_music'],
    popularity: 36,
  }),
];
