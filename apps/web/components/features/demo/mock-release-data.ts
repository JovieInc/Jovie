/**
 * Rich mock data shaped to match real production component interfaces.
 *
 * - ReleaseViewModel[] for the real ReleaseTable component
 * - AudienceMember[] for the real UnifiedTable + audience columns
 *
 * All data is static — no DB, no auth, no server actions.
 */

import type {
  ReleaseSidebarAnalytics,
  ReleaseSidebarTrack,
} from '@/components/organisms/release-sidebar/types';
import { DEMO_ARTIST_COVERS } from '@/lib/demo-artist-releases';
import {
  DEMO_ARTIST_PUBLIC_HANDLE,
  type DemoPersona,
  demoDateFromToday,
  FOUNDER_DEMO_PERSONA,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey, ReleaseViewModel } from '@/lib/discography/types';
import type { AudienceMember } from '@/types';

// ── Provider config (matches the shape ReleaseTable expects) ────────────────

export const DEMO_PROVIDER_CONFIG: Record<
  string,
  { label: string; accent: string }
> = PROVIDER_CONFIG;

// Helper to create provider links
function makeProviders(
  release: DemoPersona['releases'][number],
  persona: DemoPersona
): ReleaseViewModel['providers'] {
  const entries = Object.entries(release.providerUrls) as Array<
    [ProviderKey, string]
  >;

  return entries.map(([key, url], i) => ({
    key,
    url,
    source: 'ingested' as const,
    updatedAt: '2026-02-01T00:00:00Z',
    label: DEMO_PROVIDER_CONFIG[key].label,
    path: `/${persona.profile.handle}/${release.slug}`,
    isPrimary: i < 3,
  }));
}

// ── Release view models ─────────────────────────────────────────────────────

function makeReleaseViewModels(
  persona: DemoPersona,
  profileId: string
): ReleaseViewModel[] {
  const publicHandle =
    persona.id === INTERNAL_DJ_DEMO_PERSONA.id
      ? DEMO_ARTIST_PUBLIC_HANDLE
      : persona.profile.handle;

  return persona.releases.map(release => ({
    profileId,
    id: release.id,
    title: release.title,
    artistNames: [...release.artistNames],
    releaseDate: release.releaseDate,
    status: release.status ?? 'released',
    artworkUrl: release.artworkUrl,
    slug: release.slug,
    smartLinkPath: `/${publicHandle}/${release.slug}`,
    spotifyPopularity: release.spotifyPopularity,
    releaseType: release.releaseType,
    isExplicit: Boolean(release.tracks?.some(track => track.isExplicit)),
    totalTracks: release.totalTracks,
    totalDiscs: Math.max(
      1,
      ...(release.tracks ?? []).map(track => track.discNumber)
    ),
    totalDurationMs: release.totalDurationMs,
    upc: release.upc,
    label: release.label ?? null,
    primaryIsrc: release.primaryIsrc,
    genres: [...release.genres],
    providers: makeProviders(release, persona),
  }));
}

export const DEMO_RELEASE_VIEW_MODELS: ReleaseViewModel[] =
  makeReleaseViewModels(INTERNAL_DJ_DEMO_PERSONA, 'demo-profile');

/** Only what is out: the releases the same artist's public page lists. */
export const DEMO_RELEASED_VIEW_MODELS: ReleaseViewModel[] =
  DEMO_RELEASE_VIEW_MODELS.filter(release => release.status === 'released').map(
    release => {
      // Only the released-catalog showcase uses this artwork selection.
      if (release.artworkUrl === DEMO_ARTIST_COVERS.nightFerry) {
        return { ...release, artworkUrl: DEMO_ARTIST_COVERS.paperSatellites };
      }
      if (release.artworkUrl === DEMO_ARTIST_COVERS.glassCoast) {
        return { ...release, artworkUrl: DEMO_ARTIST_COVERS.firstFrost };
      }
      return release;
    }
  );

export const FOUNDER_DEMO_RELEASE_VIEW_MODELS: ReleaseViewModel[] =
  makeReleaseViewModels(FOUNDER_DEMO_PERSONA, 'demo-founder-profile');

function makeDemoTracks(
  release: ReleaseViewModel,
  persona: DemoPersona,
  count = Math.min(Math.max(release.totalTracks, 1), 6)
): ReleaseSidebarTrack[] {
  const personaRelease = persona.releases.find(item => item.id === release.id);
  if (personaRelease?.tracks?.length) {
    return personaRelease.tracks.slice(0, count).map(track => ({
      id: `${release.id}-track-${track.trackNumber}`,
      releaseId: release.id,
      releaseSlug: release.slug,
      title: track.title,
      slug: track.slug,
      smartLinkPath: `${release.smartLinkPath}/tracks/${track.trackNumber}`,
      trackNumber: track.trackNumber,
      discNumber: track.discNumber,
      durationMs: track.durationMs,
      isrc: track.isrc,
      isExplicit: Boolean(track.isExplicit),
      previewUrl: release.previewUrl ?? null,
      audioUrl: null,
      audioFormat: null,
      providers: release.providers,
    }));
  }

  return Array.from({ length: count }, (_, index) => {
    const trackNumber = index + 1;
    return {
      id: `${release.id}-track-${trackNumber}`,
      releaseId: release.id,
      releaseSlug: release.slug,
      title: count === 1 ? release.title : `${release.title} ${trackNumber}`,
      slug: `${release.slug}-track-${trackNumber}`,
      smartLinkPath: `${release.smartLinkPath}/tracks/${trackNumber}`,
      trackNumber,
      discNumber: 1,
      durationMs:
        release.totalDurationMs && count > 0
          ? Math.round(release.totalDurationMs / count)
          : 180_000,
      isrc: `${release.primaryIsrc ?? 'USRC00000000'}${trackNumber}`,
      isExplicit: release.isExplicit,
      previewUrl: release.previewUrl ?? null,
      audioUrl: null,
      audioFormat: null,
      providers: release.providers,
    };
  });
}

function makeDemoAnalytics(
  release: ReleaseViewModel,
  index: number
): ReleaseSidebarAnalytics {
  const totalClicks = 480 + index * 137;
  const providerClicks = release.providers.slice(0, 4).map((provider, i) => ({
    provider: provider.key,
    clicks: Math.max(24, Math.round(totalClicks / (i + 2.4))),
  }));

  const lastClickHoursAgo = 2 + index * 3;
  const lastClickAt = new Date(
    Date.now() - lastClickHoursAgo * 60 * 60 * 1000
  ).toISOString();

  return {
    totalClicks,
    last7DaysClicks: Math.max(32, Math.round(totalClicks * 0.18)),
    lastClickAt,
    providerClicks,
  };
}

export const DEMO_RELEASE_SIDEBAR_FIXTURES = Object.fromEntries(
  DEMO_RELEASE_VIEW_MODELS.map((release, index) => [
    release.id,
    {
      analytics: makeDemoAnalytics(release, index),
      tracks: makeDemoTracks(release, INTERNAL_DJ_DEMO_PERSONA),
    },
  ])
);

/** Sidebar fixtures (analytics + tracks) for any founder-catalog release list. */
export function makeFounderSidebarFixtures(
  releases: readonly ReleaseViewModel[]
) {
  return Object.fromEntries(
    releases.map((release, index) => [
      release.id,
      {
        analytics: makeDemoAnalytics(release, index),
        tracks: makeDemoTracks(
          release,
          FOUNDER_DEMO_PERSONA,
          Math.min(Math.max(release.totalTracks, 1), 6)
        ),
      },
    ])
  );
}

export const FOUNDER_DEMO_RELEASE_SIDEBAR_FIXTURES = makeFounderSidebarFixtures(
  FOUNDER_DEMO_RELEASE_VIEW_MODELS
);

// ── Audience members (50+ entries for rich demo) ────────────────────────────

const CITIES = [
  'Stockholm, SE',
  'Copenhagen, DK',
  'Berlin, DE',
  'London, UK',
  'Oslo, NO',
  'Amsterdam, NL',
  'New York, US',
  'Toronto, CA',
  'Gothenburg, SE',
  'Paris, FR',
  'Los Angeles, US',
  'Helsinki, FI',
  'Melbourne, AU',
  'Tokyo, JP',
  'Chicago, US',
  'Reykjavik, IS',
];

const SOURCES = [
  'instagram.com',
  'twitter.com',
  'tiktok.com',
  'spotify.com',
  'google.com',
  'direct',
  'youtube.com',
  'facebook.com',
  'reddit.com',
  'soundcloud.com',
];

const ACTIONS = [
  'Played Night Ferry',
  'Saved to library',
  'Shared profile',
  'Subscribed',
  'Viewed profile',
  'Clicked Spotify',
  'Clicked Apple Music',
  'Tipped $5',
  'Tipped $10',
  'Played Slow Weather',
  'Pre-saved Paper Satellites',
  'Downloaded vCard',
  'Opened smart link',
  'Played Glass Coast',
  'Followed on Spotify',
  'Added to playlist',
  'Clicked YouTube',
  'Bought Stockholm tickets',
  'Signed up for SMS',
  'Opened email',
];

const NAMES = [
  'Alex Rivera',
  'Jordan Ellis',
  'Maya Chen',
  'Sam Okafor',
  'Olivia Kask',
  'Nils Berg',
  'Lena Park',
  'Kai Nomura',
  'Mira Solberg',
  'Ren Takashi',
  'Leo Park',
  'Nova Ahmed',
];

const INTENT_TAGS: Record<string, string[]> = {
  high: ['superfan'],
  medium: ['engaged'],
};

const DEMO_DEVICE_TYPES = ['mobile', 'desktop', 'tablet'] as const;
const DEMO_AUDIENCE_BASE_TIME = new Date(
  `${demoDateFromToday(-1)}T18:00:00.000Z`
);

function getDeterministicPurchaseCount(index: number): number {
  return index < 10 ? index % 3 : 0;
}

function getDeterministicTipAmountCents(index: number): number {
  return index < 15 ? ((index * 347 + 116) % 2_000) + 100 : 0;
}

function getDeterministicTipCount(index: number): number {
  return index < 15 ? (index % 4) + 1 : 0;
}

function makeAudienceMember(index: number): AudienceMember {
  const name = NAMES[index % NAMES.length];
  const city = CITIES[index % CITIES.length];
  const [cityName, countryCode] = city.split(', ');
  const source = SOURCES[index % SOURCES.length];
  const action = ACTIONS[index % ACTIONS.length];
  const intentLevels: AudienceMember['intentLevel'][] = [
    'high',
    'medium',
    'low',
  ];
  const intentLevel = intentLevels[index % 3];
  const types: AudienceMember['type'][] = [
    'email',
    'anonymous',
    'sms',
    'spotify',
    'customer',
  ];

  // Days ago for lastSeenAt
  const daysAgo = Math.floor(index * 0.7);
  const lastSeen = new Date(DEMO_AUDIENCE_BASE_TIME);
  lastSeen.setDate(lastSeen.getDate() - daysAgo);

  return {
    id: `aud-${String(index + 1).padStart(3, '0')}`,
    type: types[index % types.length],
    displayName: name,
    locationLabel: city,
    geoCity: cityName,
    geoCountry: countryCode,
    visits: Math.max(1, Math.floor(20 - index * 0.3)),
    engagementScore: Math.max(5, 95 - index * 1.5),
    intentLevel,
    latestActions: [{ label: action, timestamp: lastSeen.toISOString() }],
    referrerHistory: [{ url: source, timestamp: lastSeen.toISOString() }],
    utmParams:
      index % 4 === 0
        ? { source: 'ig', medium: 'social', campaign: 'night-ferry' }
        : {},
    // No address: a placeholder one reads as fake in captures.
    email: null,
    // Fictional demo rows; treated as shared so the demo shows contact details.
    emailVisibleToArtist: true,
    phone: index % 5 === 0 ? `+1555${String(1000 + index).slice(0, 4)}` : null,
    spotifyConnected: index % 3 === 0,
    purchaseCount: getDeterministicPurchaseCount(index),
    tipAmountTotalCents: getDeterministicTipAmountCents(index),
    tipCount: getDeterministicTipCount(index),
    tags: INTENT_TAGS[intentLevel ?? ''] ?? [],
    deviceType: DEMO_DEVICE_TYPES[index % 3],
    lastSeenAt: lastSeen.toISOString(),
  };
}

export const DEMO_AUDIENCE_MEMBERS: AudienceMember[] = Array.from(
  { length: 12 },
  (_, i) => makeAudienceMember(i)
);
