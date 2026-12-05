import type { AvailableDSP } from '@/lib/dsp';
import { DSP_CONFIGS, GENERIC_PLATFORM_LINK_CONFIG } from '@/lib/dsp-registry';
import type { Artist } from '@/types/db';

export const COMPACT_PROFILE_ARTIST = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  name: 'Tim White',
  handle: 'timwhite',
  spotify_id: '4u',
  tagline: 'Producer, songwriter, and after-hours romantic.',
  location: null,
  hometown: null,
  career_highlights: null,
  is_verified: true,
  active_since_year: null,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-04-24T00:00:00.000Z',
  settings: {
    heroRoleLabel: 'DJ / PRODUCER',
  },
} satisfies Artist;

export const TIKTOK_PROFILE_LINK = {
  id: 'tt-1',
  artist_id: COMPACT_PROFILE_ARTIST.id,
  platform: 'tiktok',
  url: 'https://www.tiktok.com/@timwhite',
  clicks: 0,
  created_at: '2026-01-01T00:00:00.000Z',
};

export const SPOTIFY_PROFILE_DSP = {
  key: 'spotify',
  name: 'Spotify',
  url: 'https://open.spotify.com/artist/example',
  config: DSP_CONFIGS.spotify,
  platformKey: 'spotify',
} satisfies AvailableDSP;

export const DISCORD_PROFILE_LINK = {
  key: 'link_discord',
  name: 'Discord',
  url: 'https://discord.gg/example',
  config: GENERIC_PLATFORM_LINK_CONFIG,
  platformKey: null,
} satisfies AvailableDSP;
