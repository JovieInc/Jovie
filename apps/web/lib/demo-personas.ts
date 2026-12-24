import {
  buildDemoArtistShows,
  DEMO_ARTIST_AVATAR_SRC,
  DEMO_ARTIST_NAME,
  DEMO_ARTIST_SOCIAL_LINKS,
  PUBLIC_DEMO_ARTIST_NAME,
} from '@/lib/demo-artist';
import {
  buildDemoArtistReleases,
  type DemoArtistCredit,
} from '@/lib/demo-artist-catalog';
import type { ProviderKey } from '@/lib/discography/types';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

/**
 * Stable id of the built-in demo persona profile. It is never a real DB row,
 * so production API endpoints keyed on a profile/artist id (capture-dismissal,
 * PAC events) reject it with 400. Client emitters must skip calls carrying
 * this id (JOV-4932).
 */
export const DEMO_PROFILE_ID = 'demo-profile';

export interface DemoPersonaTrack {
  readonly title: string;
  readonly slug: string;
  readonly trackNumber: number;
  readonly discNumber: number;
  readonly durationMs: number;
  readonly isrc: string;
  readonly isExplicit?: boolean;
}

export interface DemoPersonaRelease {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly releaseType:
    | 'single'
    | 'ep'
    | 'album'
    | 'compilation'
    | 'music_video';
  readonly releaseDate: string;
  readonly artworkUrl: string;
  readonly totalTracks: number;
  readonly totalDurationMs: number;
  readonly upc?: string;
  readonly label?: string | null;
  readonly spotifyPopularity: number;
  readonly artistNames: readonly string[];
  readonly genres: readonly string[];
  readonly primaryIsrc: string;
  readonly providerUrls: Readonly<Partial<Record<ProviderKey, string>>>;
  readonly tracks?: readonly DemoPersonaTrack[];
  /** JSONB metadata for the release (e.g., MusicVideoMetadata for music_video type) */
  readonly metadata?: Record<string, unknown>;
  /** Release state; omitted means released. */
  readonly status?: 'released' | 'scheduled' | 'draft';
  readonly credits?: readonly DemoArtistCredit[];
  /** Why the release needs the artist's attention, when it does. */
  readonly attention?: string;
}

export interface DemoPersonaTourDate {
  readonly externalId: string;
  readonly title: string | null;
  readonly venueName: string;
  readonly city: string;
  readonly region: string | null;
  readonly country: string;
  readonly provider: 'bandsintown' | 'songkick' | 'manual';
  readonly ticketStatus: 'available' | 'sold_out' | 'cancelled';
  readonly ticketUrl: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly timezone: string | null;
  readonly startDate: string;
  readonly startTime: string | null;
}

export interface DemoPersonaSocialLink {
  readonly platform:
    | 'spotify'
    | 'apple_music'
    | 'instagram'
    | 'tiktok'
    | 'youtube'
    | 'twitter'
    | 'website'
    | 'venmo';
  readonly platformType:
    | 'music_streaming'
    | 'social'
    | 'video'
    | 'website'
    | 'payment';
  readonly url: string;
  readonly displayText: string;
  readonly sortOrder: number;
}

export interface DemoPersonaProfile {
  readonly handle: string;
  readonly displayName: string;
  readonly avatarSrc: string;
  readonly bio: string;
  readonly creatorType: 'artist';
  readonly location: string;
  readonly genres: readonly string[];
  readonly spotifyArtistId: string | null;
  readonly spotifyUrl: string | null;
  readonly appleMusicUrl: string | null;
  readonly appleMusicArtistId: string | null;
  readonly youtubeUrl: string | null;
  readonly youtubeMusicArtistId: string | null;
  readonly deezerArtistId: string | null;
  readonly tidalArtistId: string | null;
  readonly soundcloudArtistId: string | null;
  readonly bandsintownArtistName: string | null;
  readonly venmoHandle: string | null;
  readonly activeSinceYear: number | null;
  readonly spotifyFollowers: number | null;
  readonly spotifyPopularity: number | null;
  readonly isFeaturedByDefault: boolean;
  readonly isClaimedByDefault: boolean;
}

export interface DemoPersona {
  readonly id: 'founder' | 'internal-dj';
  readonly profile: DemoPersonaProfile;
  readonly socialLinks: readonly DemoPersonaSocialLink[];
  readonly releases: readonly DemoPersonaRelease[];
  readonly tourDates: readonly DemoPersonaTourDate[];
}

export const FOUNDER_DEMO_PERSONA: DemoPersona = {
  id: 'founder',
  profile: {
    handle: TIM_WHITE_PROFILE.handle,
    displayName: TIM_WHITE_PROFILE.name,
    avatarSrc: TIM_WHITE_PROFILE.avatarSrc,
    bio: 'Artist',
    creatorType: 'artist',
    location: 'San Francisco, CA',
    genres: ['Electronic', 'Dance'],
    spotifyArtistId: TIM_WHITE_PROFILE.spotifyArtistId,
    spotifyUrl: TIM_WHITE_PROFILE.spotifyUrl,
    appleMusicUrl: 'https://music.apple.com/us/search?term=Tim%20White',
    appleMusicArtistId: null,
    youtubeUrl: 'https://www.youtube.com/@timwhite',
    youtubeMusicArtistId: null,
    deezerArtistId: null,
    tidalArtistId: null,
    soundcloudArtistId: null,
    bandsintownArtistName: null,
    venmoHandle: 'timwhite',
    activeSinceYear: 2021,
    spotifyFollowers: 12450,
    spotifyPopularity: 62,
    isFeaturedByDefault: true,
    isClaimedByDefault: true,
  },
  socialLinks: [
    {
      platform: 'spotify',
      platformType: 'music_streaming',
      url: TIM_WHITE_PROFILE.spotifyUrl,
      displayText: 'Listen on Spotify',
      sortOrder: 1,
    },
    {
      platform: 'apple_music',
      platformType: 'music_streaming',
      url: 'https://music.apple.com/us/search?term=Tim%20White',
      displayText: 'Listen on Apple Music',
      sortOrder: 2,
    },
    {
      platform: 'instagram',
      platformType: 'social',
      url: 'https://instagram.com/timwhite',
      displayText: 'Instagram',
      sortOrder: 3,
    },
    {
      platform: 'website',
      platformType: 'website',
      url: 'https://jov.ie/tim',
      displayText: 'Jovie profile',
      sortOrder: 4,
    },
  ],
  releases: [
    {
      id: 'tim-the-deep-end',
      title: 'The Deep End',
      slug: 'the-deep-end',
      releaseType: 'single',
      releaseDate: '2026-05-08',
      artworkUrl: '/img/releases/the-deep-end.jpg',
      totalTracks: 1,
      totalDurationMs: 214000,
      upc: '196871050815',
      label: 'Jovie Demo',
      spotifyPopularity: 68,
      artistNames: ['Tim White', 'Cosmic Gate'],
      genres: ['Trance', 'Electronic'],
      primaryIsrc: 'USJV12605081',
      providerUrls: {
        spotify:
          'https://open.spotify.com/search/The%20Deep%20End%20Tim%20White%20Cosmic%20Gate',
        apple_music:
          'https://music.apple.com/us/search?term=The%20Deep%20End%20Tim%20White%20Cosmic%20Gate',
        youtube_music:
          'https://music.youtube.com/search?q=The+Deep+End+Tim+White+Cosmic+Gate',
        amazon_music:
          'https://music.amazon.com/search/The%20Deep%20End%20Tim%20White%20Cosmic%20Gate',
        tidal:
          'https://listen.tidal.com/search?q=The%20Deep%20End%20Tim%20White%20Cosmic%20Gate',
      },
      tracks: [
        {
          title: 'The Deep End',
          slug: 'the-deep-end',
          trackNumber: 1,
          discNumber: 1,
          durationMs: 214000,
          isrc: 'USJV12605081',
        },
      ],
    },
    {
      id: 'tim-never-say-a-word',
      title: 'Never Say a Word',
      slug: 'never-say-a-word',
      releaseType: 'music_video',
      releaseDate: '2026-03-27',
      artworkUrl: '/img/releases/never-say-a-word.jpg',
      totalTracks: 1,
      totalDurationMs: 197000,
      upc: '196871032706',
      label: 'Jovie Demo',
      spotifyPopularity: 58,
      artistNames: ['Tim White'],
      genres: ['Electronic', 'Pop'],
      primaryIsrc: 'USJV12603271',
      providerUrls: {
        spotify:
          'https://open.spotify.com/search/Never%20Say%20a%20Word%20Tim%20White',
        apple_music:
          'https://music.apple.com/us/search?term=Never%20Say%20a%20Word%20Tim%20White',
        youtube_music:
          'https://music.youtube.com/search?q=Never+Say+a+Word+Tim+White',
        amazon_music:
          'https://music.amazon.com/search/Never%20Say%20a%20Word%20Tim%20White',
      },
      tracks: [
        {
          title: 'Never Say a Word',
          slug: 'never-say-a-word',
          trackNumber: 1,
          discNumber: 1,
          durationMs: 197000,
          isrc: 'USJV12603271',
        },
      ],
    },
    {
      id: 'tim-take-me-over',
      title: 'Take Me Over',
      slug: 'take-me-over',
      releaseType: 'single',
      releaseDate: '2025-11-14',
      artworkUrl: '/img/releases/take-me-over.jpg',
      totalTracks: 1,
      totalDurationMs: 188000,
      upc: '196871111409',
      label: 'Jovie Demo',
      spotifyPopularity: 54,
      artistNames: ['Tim White'],
      genres: ['Electronic', 'Dance'],
      primaryIsrc: 'USJV12511141',
      providerUrls: {
        spotify:
          'https://open.spotify.com/search/Take%20Me%20Over%20Tim%20White',
        apple_music:
          'https://music.apple.com/us/search?term=Take%20Me%20Over%20Tim%20White',
        youtube_music:
          'https://music.youtube.com/search?q=Take+Me+Over+Tim+White',
        amazon_music:
          'https://music.amazon.com/search/Take%20Me%20Over%20Tim%20White',
      },
      tracks: [
        {
          title: 'Take Me Over',
          slug: 'take-me-over',
          trackNumber: 1,
          discNumber: 1,
          durationMs: 188000,
          isrc: 'USJV12511141',
        },
      ],
    },
  ],
  tourDates: [],
};

/**
 * The signed-in demo artist: Ivo Lindqvist (`lib/demo-artist.ts`). The id
 * and the reserved `calvin-demo` handle stay fixed because tests, seeds and
 * routes key on them; everything a person sees comes from the demo artist.
 * Public marketing pages use `toPublicDemoPersona()` instead.
 */
export const INTERNAL_DJ_DEMO_PERSONA: DemoPersona = {
  id: 'internal-dj',
  profile: {
    handle: 'calvin-demo',
    displayName: DEMO_ARTIST_NAME,
    avatarSrc: DEMO_ARTIST_AVATAR_SRC,
    bio: 'Night-drive electronic producer from Gothenburg. Records at the harbour and releases on his own label.',
    creatorType: 'artist',
    location: 'Gothenburg, SE',
    genres: ['Melodic House', 'Ambient', 'Electronic'],
    spotifyArtistId: null,
    spotifyUrl: DEMO_ARTIST_SOCIAL_LINKS[0].url,
    appleMusicUrl: DEMO_ARTIST_SOCIAL_LINKS[1].url,
    appleMusicArtistId: null,
    youtubeUrl: 'https://www.youtube.com/@ivolindqvist.music',
    youtubeMusicArtistId: null,
    deezerArtistId: null,
    tidalArtistId: null,
    soundcloudArtistId: null,
    bandsintownArtistName: DEMO_ARTIST_NAME,
    venmoHandle: 'ivolindqvist',
    activeSinceYear: 2019,
    spotifyFollowers: 48_200,
    spotifyPopularity: 54,
    isFeaturedByDefault: false,
    isClaimedByDefault: true,
  },
  socialLinks: DEMO_ARTIST_SOCIAL_LINKS,
  releases: buildDemoArtistReleases(),
  tourDates: buildDemoArtistShows(),
};

/** Releases a listener can see: live, or scheduled with a pre-save. */
export function publicDemoReleases(persona: DemoPersona): DemoPersonaRelease[] {
  return persona.releases.filter(
    release => (release.status ?? 'released') !== 'draft'
  );
}

/**
 * The demo artist as a public marketing page shows it: the same covers and
 * catalog, named "Example creator", with no follower count or popularity
 * (`no-invented-customer.mjs`).
 */
export function toPublicDemoPersona(persona: DemoPersona): DemoPersona {
  const name = persona.profile.displayName;
  const variants = [name, encodeURIComponent(name), name.replace(/\s+/g, '+')];
  const publicReleases = JSON.parse(
    variants.reduce(
      (json, variant) => json.split(variant).join(PUBLIC_DEMO_ARTIST_NAME),
      JSON.stringify(publicDemoReleases(persona))
    )
  ) as DemoPersonaRelease[];
  return {
    ...persona,
    profile: {
      ...persona.profile,
      handle: 'example',
      displayName: PUBLIC_DEMO_ARTIST_NAME,
      spotifyUrl: null,
      appleMusicUrl: null,
      youtubeUrl: null,
      bandsintownArtistName: null,
      venmoHandle: null,
      spotifyFollowers: null,
      spotifyPopularity: null,
    },
    socialLinks: [],
    releases: publicReleases,
    tourDates: persona.tourDates.map(show => ({
      ...show,
      ticketUrl: null,
    })),
  };
}

export function getInternalDemoPersona(id: DemoPersona['id']): DemoPersona {
  return id === 'founder' ? FOUNDER_DEMO_PERSONA : INTERNAL_DJ_DEMO_PERSONA;
}
