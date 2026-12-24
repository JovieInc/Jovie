import { buildDemoProfile } from '@/features/demo/mock-dashboard-data';
import { StaticArtistPage } from '@/features/profile/StaticArtistPage';
import {
  INTERNAL_DJ_DEMO_PERSONA,
  publicDemoReleases,
  toPublicDemoPersona,
} from '@/lib/demo-personas';
import type { Artist, LegacySocialLink } from '@/types/db';
import { DemoClientProviders } from './DemoClientProviders';

/** Extracted accent for the demo artist avatar, as authored [r, g, b]. */
const DEMO_PUBLIC_ACCENT_RGB = [207, 130, 76] as const;

function rgbToHex(rgb: readonly number[]) {
  return `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * `public` is what marketing pages capture: "Example creator", no verified
 * badge, no counts (`no-invented-customer.mjs`). `signed-in` is the account
 * as its owner, tests and judges see it: Ivo Lindqvist (JOV-17950).
 */
export type DemoProfileAudience = 'public' | 'signed-in';

function buildDemoPublicArtist(audience: DemoProfileAudience) {
  const persona =
    audience === 'public'
      ? toPublicDemoPersona(INTERNAL_DJ_DEMO_PERSONA)
      : INTERNAL_DJ_DEMO_PERSONA;
  const profile = buildDemoProfile();
  const DEMO_PUBLIC_PROFILE =
    audience === 'public'
      ? {
          ...profile,
          username: persona.profile.handle,
          displayName: persona.profile.displayName,
          venmoHandle: null,
          spotifyUrl: null,
          appleMusicUrl: null,
          youtubeUrl: null,
          spotifyId: null,
          bandsintownArtistName: null,
          isVerified: false,
          spotifyFollowers: null,
          spotifyPopularity: null,
        }
      : profile;

  const DEMO_PUBLIC_THEME = {
    ...DEMO_PUBLIC_PROFILE.theme,
    profileAccent: {
      version: 1 as const,
      primaryHex: rgbToHex(DEMO_PUBLIC_ACCENT_RGB),
      sourceUrl:
        DEMO_PUBLIC_PROFILE.avatarUrl ??
        INTERNAL_DJ_DEMO_PERSONA.profile.avatarSrc ??
        'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f',
    },
  };
  const DEMO_PUBLIC_ARTIST: Artist = {
    id: DEMO_PUBLIC_PROFILE.id,
    owner_user_id: DEMO_PUBLIC_PROFILE.userId ?? 'demo-user-001',
    handle: DEMO_PUBLIC_PROFILE.username,
    spotify_id:
      DEMO_PUBLIC_PROFILE.spotifyId ??
      INTERNAL_DJ_DEMO_PERSONA.profile.spotifyArtistId ??
      '',
    name:
      DEMO_PUBLIC_PROFILE.displayName ??
      INTERNAL_DJ_DEMO_PERSONA.profile.displayName,
    image_url: DEMO_PUBLIC_PROFILE.avatarUrl ?? undefined,
    tagline: DEMO_PUBLIC_PROFILE.bio ?? undefined,
    theme: DEMO_PUBLIC_THEME,
    settings: DEMO_PUBLIC_PROFILE.settings ?? {},
    spotify_url: DEMO_PUBLIC_PROFILE.spotifyUrl ?? undefined,
    apple_music_url: DEMO_PUBLIC_PROFILE.appleMusicUrl ?? undefined,
    youtube_url: DEMO_PUBLIC_PROFILE.youtubeUrl ?? undefined,
    apple_music_id: DEMO_PUBLIC_PROFILE.appleMusicId ?? undefined,
    youtube_music_id: DEMO_PUBLIC_PROFILE.youtubeMusicId ?? undefined,
    deezer_id: DEMO_PUBLIC_PROFILE.deezerId ?? undefined,
    tidal_id: DEMO_PUBLIC_PROFILE.tidalId ?? undefined,
    soundcloud_id: DEMO_PUBLIC_PROFILE.soundcloudId ?? undefined,
    venmo_handle: DEMO_PUBLIC_PROFILE.venmoHandle ?? undefined,
    location: DEMO_PUBLIC_PROFILE.location ?? null,
    hometown: null,
    active_since_year: DEMO_PUBLIC_PROFILE.activeSinceYear ?? null,
    genres: DEMO_PUBLIC_PROFILE.genres ?? null,
    career_highlights: DEMO_PUBLIC_PROFILE.careerHighlights ?? null,
    target_playlists: DEMO_PUBLIC_PROFILE.targetPlaylists ?? null,
    published: Boolean(DEMO_PUBLIC_PROFILE.isPublic),
    is_verified: Boolean(DEMO_PUBLIC_PROFILE.isVerified),
    is_featured: Boolean(DEMO_PUBLIC_PROFILE.isFeatured),
    marketing_opt_out: Boolean(DEMO_PUBLIC_PROFILE.marketingOptOut),
    created_at: DEMO_PUBLIC_PROFILE.createdAt.toISOString(),
  };

  const DEMO_PUBLIC_SOCIAL_LINKS: readonly LegacySocialLink[] = [
    {
      id: 'demo-social-spotify',
      artist_id: DEMO_PUBLIC_ARTIST.id,
      platform: 'spotify',
      url:
        DEMO_PUBLIC_ARTIST.spotify_url ??
        INTERNAL_DJ_DEMO_PERSONA.profile.spotifyUrl ??
        'https://open.spotify.com',
      clicks: 1432,
      created_at: DEMO_PUBLIC_ARTIST.created_at,
    },
    {
      id: 'demo-social-instagram',
      artist_id: DEMO_PUBLIC_ARTIST.id,
      platform: 'instagram',
      url: 'https://instagram.com/ivolindqvist.music',
      clicks: 824,
      created_at: DEMO_PUBLIC_ARTIST.created_at,
    },
    {
      id: 'demo-social-youtube',
      artist_id: DEMO_PUBLIC_ARTIST.id,
      platform: 'youtube',
      url: 'https://www.youtube.com/@ivolindqvist.music',
      clicks: 512,
      created_at: DEMO_PUBLIC_ARTIST.created_at,
    },
    ...(DEMO_PUBLIC_ARTIST.venmo_handle
      ? [
          {
            id: 'demo-social-venmo',
            artist_id: DEMO_PUBLIC_ARTIST.id,
            platform: 'venmo',
            url: `https://venmo.com/${DEMO_PUBLIC_ARTIST.venmo_handle.replace(/^@/, '')}`,
            clicks: 276,
            created_at: DEMO_PUBLIC_ARTIST.created_at,
          } satisfies LegacySocialLink,
        ]
      : []),
  ];

  return {
    artist: DEMO_PUBLIC_ARTIST,
    socialLinks: audience === 'public' ? [] : [...DEMO_PUBLIC_SOCIAL_LINKS],
    releases: publicDemoReleases(persona),
    genres: DEMO_PUBLIC_PROFILE.genres,
  };
}

export function DemoPublicProfileSurface({
  audience = 'public',
}: Readonly<{ audience?: DemoProfileAudience }>) {
  const { artist, socialLinks, releases, genres } =
    buildDemoPublicArtist(audience);
  return (
    <DemoClientProviders>
      <div
        data-testid='demo-showcase-public-profile'
        data-demo-audience={audience}
      >
        <StaticArtistPage
          presentation='compact-preview'
          mode='profile'
          artist={artist}
          releases={releases}
          socialLinks={socialLinks}
          contacts={[]}
          subtitle='Producer · Gothenburg'
          showBackButton={false}
          showFooter
          showSubscriptionConfirmedBanner={false}
          genres={genres}
        />
      </div>
    </DemoClientProviders>
  );
}
