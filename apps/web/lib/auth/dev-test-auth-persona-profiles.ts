import type { DevTestAuthPersona } from '@/lib/auth/dev-test-auth-types';
import { DEMO_ARTIST_NAME } from '@/lib/demo-artist';

export interface DevTestAuthPersonaProfile {
  readonly username: string;
  readonly fullName: string;
  readonly bio: string;
  readonly venmoHandle: string;
  readonly spotifyUrl: string | null;
}

export const DEV_TEST_AUTH_READY_SPOTIFY_URL =
  'https://open.spotify.com/artist/4NHQUkpP4uKj7LKEMstSxN';

/** Made-up profile rows for each dev test persona; emails live in identity. */
export const DEV_TEST_AUTH_PERSONA_PROFILES = {
  creator: {
    username: 'browse-test-user',
    fullName: 'Browse Test User',
    bio: 'Stable creator profile for local browse QA and dashboard verification.',
    venmoHandle: 'browse-test-user',
    spotifyUrl: null,
  },
  'creator-ready': {
    username: 'browse-ready-user',
    fullName: DEMO_ARTIST_NAME,
    bio: 'Stable creator profile with a publishable baseline for perf measurement.',
    venmoHandle: 'browse-ready-user',
    spotifyUrl: DEV_TEST_AUTH_READY_SPOTIFY_URL,
  },
  // A large, old catalog for real-world screen captures (JOV-17993).
  'creator-heavy': {
    username: 'browse-heavy-user',
    fullName: 'Heavy Catalog Artist',
    bio: 'Made-up artist with a large, old catalog for real-world screen captures.',
    venmoHandle: 'browse-heavy-user',
    spotifyUrl: null,
  },
  admin: {
    username: 'browse-admin-user',
    fullName: 'Browse Admin',
    bio: 'Stable admin profile for local perf checks and admin-shell QA.',
    venmoHandle: 'browse-admin-user',
    spotifyUrl: null,
  },
} as const satisfies Record<DevTestAuthPersona, DevTestAuthPersonaProfile>;
