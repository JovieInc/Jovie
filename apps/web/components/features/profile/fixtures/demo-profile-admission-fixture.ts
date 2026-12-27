import type { PublicRelease } from '@/features/profile/releases/types';
import {
  DEMO_ARTIST_PUBLIC_HANDLE,
  DEMO_ARTIST_PUBLIC_RELEASES,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-artist';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist, LegacySocialLink } from '@/types/db';

export const DEMO_PROFILE_ADMISSION_LONG_TITLE =
  'Glass Coast (Harbour Lights Remix)';

export type DemoProfileCoverCase = 'bright' | 'small';

const CREATED_AT = '2026-01-10T00:00:00.000Z';

export function getDemoProfileAdmissionArtist(): Artist {
  const persona = INTERNAL_DJ_DEMO_PERSONA.profile;
  return {
    id: DEMO_PROFILE_ID,
    owner_user_id: 'demo-profile-owner',
    handle: DEMO_ARTIST_PUBLIC_HANDLE,
    spotify_id: '',
    name: persona.displayName,
    image_url: persona.avatarSrc,
    tagline: persona.bio,
    settings: {},
    spotify_url: persona.spotifyUrl ?? undefined,
    apple_music_url: persona.appleMusicUrl ?? undefined,
    youtube_url: persona.youtubeUrl ?? undefined,
    location: persona.location,
    active_since_year: persona.activeSinceYear,
    genres: [...persona.genres],
    published: true,
    is_verified: false,
    is_featured: false,
    marketing_opt_out: false,
    created_at: CREATED_AT,
  };
}

export function getDemoProfileAdmissionSocialLinks(): LegacySocialLink[] {
  return INTERNAL_DJ_DEMO_PERSONA.socialLinks.map((link, index) => ({
    id: `demo-social-${index}`,
    artist_id: DEMO_PROFILE_ID,
    platform: link.platform,
    url: link.url,
    clicks: 0,
    created_at: CREATED_AT,
    is_visible: true,
  }));
}

function artworkForCase(
  artworkUrl: string,
  cover: DemoProfileCoverCase | undefined,
  artworkNone: boolean,
  isLead: boolean
): string | null {
  if (!isLead) return artworkUrl;
  if (artworkNone) return null;
  if (cover === 'bright') return '/renders/featured-shelf-bright-cover.png';
  if (cover === 'small') return '/renders/featured-shelf-small-cover.png';
  return artworkUrl;
}

export function getDemoProfileAdmissionReleases(options: {
  readonly releases?: 'one' | 'none' | 'forty';
  readonly longTitles?: boolean;
  readonly cover?: DemoProfileCoverCase;
  readonly artworkNone?: boolean;
}): PublicRelease[] {
  if (options.releases === 'none') return [];
  const source =
    options.releases === 'one'
      ? DEMO_ARTIST_PUBLIC_RELEASES.slice(0, 1)
      : DEMO_ARTIST_PUBLIC_RELEASES;
  const catalog =
    options.releases === 'forty'
      ? Array.from({ length: 41 }, (_, index) => {
          const release =
            source[index % source.length] ?? DEMO_ARTIST_PUBLIC_RELEASES[0];
          if (!release) throw new Error('Missing demo catalog');
          return {
            ...release,
            ...(index >= source.length && {
              title: `Harbour session ${index - source.length + 1}`,
              releaseDate: `${2024 - Math.floor(index / 10)}-01-01`,
            }),
            id: `${release.id}-${index}`,
            slug: `${release.slug}-${index}`,
          };
        })
      : source;
  return catalog.map((release, index) => ({
    id: release.id,
    title:
      options.longTitles &&
      (index === 0 || release.title === DEMO_PROFILE_ADMISSION_LONG_TITLE)
        ? DEMO_PROFILE_ADMISSION_LONG_TITLE
        : release.title,
    slug: release.slug,
    releaseType: release.releaseType,
    releaseDate: `${release.releaseDate}T00:00:00.000Z`,
    artworkUrl: artworkForCase(
      release.artworkUrl,
      options.cover,
      options.artworkNone === true,
      index === 0
    ),
    artistNames:
      release.title === 'First Frost'
        ? [...release.artistNames, 'Harbour Lights']
        : [...release.artistNames],
    previewUrl: null,
  }));
}

export function getDemoProfileAdmissionTourDates(): TourDateViewModel[] {
  return INTERNAL_DJ_DEMO_PERSONA.tourDates.map((date, index) => ({
    id: `demo-tour-${index}`,
    profileId: DEMO_PROFILE_ID,
    externalId: date.externalId,
    provider: date.provider,
    eventType: 'tour',
    confirmationStatus: 'confirmed',
    reviewedAt: CREATED_AT,
    title: date.title,
    startDate: date.startDate,
    startTime: date.startTime,
    timezone: date.timezone,
    venueName: date.venueName,
    city: date.city,
    region: date.region,
    country: date.country,
    latitude: date.latitude,
    longitude: date.longitude,
    ticketUrl: date.ticketUrl,
    ticketStatus: date.ticketStatus,
    lastSyncedAt: CREATED_AT,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  }));
}

export function getDemoProfileAdmissionLatestRelease(
  releases: readonly PublicRelease[]
) {
  const lead = releases[0];
  if (!lead) return null;
  return {
    title: lead.title,
    slug: lead.slug,
    artworkUrl: lead.artworkUrl,
    releaseDate: lead.releaseDate,
    releaseType: lead.releaseType,
  };
}
