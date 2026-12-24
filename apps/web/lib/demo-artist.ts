/**
 * The demo artist, Ivo Lindqvist (JOV-17950): one invented, believable artist
 * that every demo fixture, PR picture and product shot renders. Not a real
 * person; covers are procedural stills from
 * `scripts/demo-artists/render-demo-covers.py`.
 */
import {
  DEMO_ARTIST_COVERS,
  DEMO_ARTIST_PUBLIC_HANDLE,
  DEMO_ARTIST_RELEASES,
  demoDateFromToday,
  IVO_ART,
  IVO_NAME,
} from './demo-artist-releases';
import type {
  DemoPersona,
  DemoPersonaRelease,
  DemoPersonaTourDate,
} from './demo-personas';

export {
  DEMO_ARTIST_COVERS,
  DEMO_ARTIST_PUBLIC_HANDLE,
  DEMO_ARTIST_VIDEO_STILL,
  demoDateFromToday,
} from './demo-artist-releases';

export const INTERNAL_DJ_DEMO_PERSONA: DemoPersona = {
  id: 'internal-dj',
  profile: {
    handle: DEMO_ARTIST_PUBLIC_HANDLE,
    displayName: IVO_NAME,
    avatarSrc: `${IVO_ART}/avatar.webp`,
    bio: 'Stockholm producer making slow, nocturnal electronic records for late trains, long drives and the last hour of the night.',
    creatorType: 'artist',
    location: 'Stockholm, Sweden',
    genres: ['Electronic', 'Melodic House', 'Ambient'],
    spotifyArtistId: null,
    spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(IVO_NAME)}`,
    appleMusicUrl: `https://music.apple.com/us/search?term=${encodeURIComponent(IVO_NAME)}`,
    appleMusicArtistId: null,
    youtubeUrl: 'https://www.youtube.com/@ivolindqvist',
    youtubeMusicArtistId: null,
    deezerArtistId: null,
    tidalArtistId: null,
    soundcloudArtistId: null,
    bandsintownArtistName: IVO_NAME,
    venmoHandle: DEMO_ARTIST_PUBLIC_HANDLE,
    activeSinceYear: 2019,
    spotifyFollowers: 48_200,
    spotifyPopularity: 54,
    isFeaturedByDefault: false,
    isClaimedByDefault: true,
  },
  socialLinks: [
    {
      platform: 'spotify',
      platformType: 'music_streaming',
      url: `https://open.spotify.com/search/${encodeURIComponent(IVO_NAME)}`,
      displayText: 'Listen on Spotify',
      sortOrder: 1,
    },
    {
      platform: 'apple_music',
      platformType: 'music_streaming',
      url: `https://music.apple.com/us/search?term=${encodeURIComponent(IVO_NAME)}`,
      displayText: 'Listen on Apple Music',
      sortOrder: 2,
    },
    {
      platform: 'instagram',
      platformType: 'social',
      url: `https://instagram.com/${DEMO_ARTIST_PUBLIC_HANDLE}`,
      displayText: 'Instagram',
      sortOrder: 3,
    },
    {
      platform: 'tiktok',
      platformType: 'social',
      url: `https://www.tiktok.com/@${DEMO_ARTIST_PUBLIC_HANDLE}`,
      displayText: 'TikTok',
      sortOrder: 4,
    },
    {
      platform: 'youtube',
      platformType: 'video',
      url: `https://www.youtube.com/@${DEMO_ARTIST_PUBLIC_HANDLE}`,
      displayText: 'YouTube',
      sortOrder: 5,
    },
    {
      platform: 'website',
      platformType: 'website',
      url: `https://jov.ie/${DEMO_ARTIST_PUBLIC_HANDLE}`,
      displayText: 'Jovie profile',
      sortOrder: 6,
    },
  ],
  releases: DEMO_ARTIST_RELEASES,
  tourDates: [
    [
      'ivo-stockholm',
      'Night Ferry Release Show',
      'Södra Teatern',
      'Stockholm',
      'Sweden',
      59.3165,
      18.0745,
      'Europe/Stockholm',
      12,
      '+01:00',
      'available',
    ],
    [
      'ivo-copenhagen',
      null,
      'Pumpehuset',
      'Copenhagen',
      'Denmark',
      55.6786,
      12.5658,
      'Europe/Copenhagen',
      19,
      '+01:00',
      'available',
    ],
    [
      'ivo-berlin',
      null,
      'Lido',
      'Berlin',
      'Germany',
      52.4995,
      13.4459,
      'Europe/Berlin',
      27,
      '+01:00',
      'sold_out',
    ],
    [
      'ivo-london',
      'Slow Weather Live',
      'Village Underground',
      'London',
      'UK',
      51.5245,
      -0.0784,
      'Europe/London',
      41,
      '+00:00',
      'available',
    ],
  ].map(
    ([
      externalId,
      title,
      venueName,
      city,
      country,
      latitude,
      longitude,
      timezone,
      days,
      offset,
      ticketStatus,
    ]) => {
      const date = demoDateFromToday(days as number);
      return {
        externalId: externalId as string,
        title: title as string | null,
        venueName: venueName as string,
        city: city as string,
        region: null,
        country: country as string,
        provider: 'manual' as const,
        ticketStatus: ticketStatus as DemoPersonaTourDate['ticketStatus'],
        ticketUrl: `https://tickets.example.com/${DEMO_ARTIST_PUBLIC_HANDLE}/${String(city).toLowerCase()}`,
        latitude: latitude as number,
        longitude: longitude as number,
        timezone: timezone as string,
        startDate: `${date}T20:00:00${offset as string}`,
        startTime: '8:00 PM',
      };
    }
  ),
};

/** Releases a fan can see: live ones, newest first. */
export const DEMO_ARTIST_PUBLIC_RELEASES: readonly DemoPersonaRelease[] =
  INTERNAL_DJ_DEMO_PERSONA.releases
    .filter(release => (release.status ?? 'released') === 'released')
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));

/** The demo artist's merch, shown wherever a product shot needs a store. */
export const DEMO_ARTIST_MERCH = [
  {
    id: 'ivo-merch-night-ferry-vinyl',
    title: 'Night Ferry 12" vinyl',
    priceCents: 2800,
    imageUrl: DEMO_ARTIST_COVERS.nightFerry,
    url: `https://store.example.com/${DEMO_ARTIST_PUBLIC_HANDLE}/night-ferry-vinyl`,
  },
] as const;
