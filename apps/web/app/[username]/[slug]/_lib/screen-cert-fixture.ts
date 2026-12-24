/**
 * Deterministic, source-backed fixture for the smart-link screen-certification
 * producer (JOV-7127). It lets `ContentSmartLinkPage` and `TrackDeepLinkPage`
 * — the exact registered sources for `web.smartlink-release` and
 * `web.smartlink-track` — render without a database, so the Product
 * Screenshots workflow can capture exact-head proof against a production
 * build with `DATABASE_URL=postgresql://localhost/noop`.
 *
 * Admission is double-gated. Both must hold before either page reads this
 * fixture instead of the database:
 *  - the username is an exact, permanently reserved handle
 *    (`isReservedPublicProfileIdentity`, reason `screen_cert_fixture`), so no
 *    real creator can ever claim it and collide with this route;
 *  - `isRenderFixtureEnabled()` additionally fails closed on a real
 *    production deployment (`VERCEL_ENV === 'production'`) regardless of the
 *    requested username, so this can never serve real traffic even if the
 *    reservation above were ever removed.
 *
 * Never import this module from a non-fixture code path, and never widen the
 * admission check beyond the exact reserved username.
 */
import {
  DEMO_ARTIST_AVATAR_SRC,
  DEMO_ARTIST_LEAD_COVER_SRC,
  DEMO_ARTIST_NAME,
} from '@/lib/demo-artist';
import {
  isRenderFixtureEnabled,
  type RenderFixtureEnv,
} from '@/lib/render-fixture-policy';
import type { getContentBySlug, getCreatorByUsername } from './data';

/** Exact reserved handle — see `public-profile-identity-policy.ts`. */
export const SCREEN_CERT_SMARTLINK_USERNAME = 'jovie-screen-fixture';

/**
 * Profile-root admission for the reserved smart-link fixture handle.
 * The release page links to `/${handle}`, and the capture server prefetches
 * that RSC. Without this gate the noop database 404s the prefetch.
 */
export function isScreenCertSmartLinkProfileRequest(
  username: string,
  env?: RenderFixtureEnv
): boolean {
  return (
    username.trim().toLowerCase() === SCREEN_CERT_SMARTLINK_USERNAME &&
    isRenderFixtureEnabled(env)
  );
}

export const SCREEN_CERT_SMARTLINK_RELEASE_SLUG = 'screen-cert-release';
export const SCREEN_CERT_SMARTLINK_TRACK_SLUG = 'screen-cert-track';

type FixtureCreator = NonNullable<
  Awaited<ReturnType<typeof getCreatorByUsername>>
>;
type FixtureContent = NonNullable<Awaited<ReturnType<typeof getContentBySlug>>>;

/** Same labels as `CREDIT_ROLE_LABELS` in `./data`, which tests mock. */
const SCREEN_CERT_CREDIT_LABELS = {
  producer: 'Producer',
  mix_engineer: 'Mix engineer',
  mastering_engineer: 'Mastering engineer',
} as const;

export const SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR: FixtureCreator = {
  id: 'screen-cert-fixture-creator',
  userId: null,
  displayName: DEMO_ARTIST_NAME,
  username: SCREEN_CERT_SMARTLINK_USERNAME,
  usernameNormalized: SCREEN_CERT_SMARTLINK_USERNAME,
  avatarUrl: DEMO_ARTIST_AVATAR_SRC,
  settings: null,
  spotifyUrl: null,
  appleMusicUrl: null,
  youtubeUrl: null,
  musicbrainzId: null,
  isPublic: true,
  isClaimed: true,
};

/** The demo artist's lead cover (`lib/demo-artist.ts`). */
const SCREEN_CERT_SMARTLINK_ARTWORK_URL = DEMO_ARTIST_LEAD_COVER_SRC;

export const SCREEN_CERT_SMARTLINK_RELEASE_CONTENT: FixtureContent = {
  type: 'release',
  id: 'screen-cert-fixture-release',
  title: 'Night Ferry',
  slug: SCREEN_CERT_SMARTLINK_RELEASE_SLUG,
  artworkUrl: SCREEN_CERT_SMARTLINK_ARTWORK_URL,
  releaseDate: new Date('2026-11-27T00:00:00.000Z'),
  revealDate: null,
  providerLinks: [
    {
      providerId: 'spotify',
      url: 'https://open.spotify.com/search/Night%20Ferry%20Ivo%20Lindqvist',
    },
    {
      providerId: 'apple_music',
      url: 'https://music.apple.com/us/search?term=Night%20Ferry%20Ivo%20Lindqvist',
    },
    {
      providerId: 'youtube_music',
      url: 'https://music.youtube.com/search?q=Night+Ferry+Ivo+Lindqvist',
    },
    {
      providerId: 'amazon_music',
      url: 'https://music.amazon.com/search/Night%20Ferry%20Ivo%20Lindqvist',
    },
    {
      providerId: 'tidal',
      url: 'https://listen.tidal.com/search?q=Night%20Ferry%20Ivo%20Lindqvist',
    },
    {
      providerId: 'deezer',
      url: 'https://www.deezer.com/search/Night%20Ferry%20Ivo%20Lindqvist',
    },
  ],
  artworkSizes: null,
  metadata: null,
  releaseType: 'single',
  totalTracks: 1,
  previewUrl: null,
  previewMetadata: null,
  releaseId: null,
  releaseSlug: null,
  releaseTitle: null,
  credits: [
    {
      role: 'producer',
      label: SCREEN_CERT_CREDIT_LABELS.producer,
      entries: [
        {
          artistId: 'screen-cert-credit-producer',
          name: DEMO_ARTIST_NAME,
          handle: SCREEN_CERT_SMARTLINK_USERNAME,
          role: 'producer',
          position: 1,
        },
      ],
    },
    {
      role: 'mix_engineer',
      label: SCREEN_CERT_CREDIT_LABELS.mix_engineer,
      entries: [
        {
          artistId: 'screen-cert-credit-mix',
          name: 'Mira Holm',
          handle: null,
          role: 'mix_engineer',
          position: 1,
        },
      ],
    },
    {
      role: 'mastering_engineer',
      label: SCREEN_CERT_CREDIT_LABELS.mastering_engineer,
      entries: [
        {
          artistId: 'screen-cert-credit-mastering',
          name: 'Jonas Ek',
          handle: null,
          role: 'mastering_engineer',
          position: 1,
        },
      ],
    },
  ],
  primaryArtists: [
    {
      artistId: 'screen-cert-credit-primary',
      name: DEMO_ARTIST_NAME,
      handle: SCREEN_CERT_SMARTLINK_USERNAME,
      role: 'main_artist',
      position: 1,
      isPrimary: true,
    },
  ],
  durationMs: 236_000,
  isrc: null,
  upc: null,
  trackNumber: null,
};

export const SCREEN_CERT_SMARTLINK_TRACK_CONTENT: FixtureContent = {
  ...SCREEN_CERT_SMARTLINK_RELEASE_CONTENT,
  type: 'track',
  id: 'screen-cert-fixture-track',
  title: 'Night Ferry (Aster Vale Remix)',
  slug: SCREEN_CERT_SMARTLINK_TRACK_SLUG,
  releaseId: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.id,
  releaseSlug: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.slug,
  releaseTitle: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.title,
  trackNumber: 1,
};
