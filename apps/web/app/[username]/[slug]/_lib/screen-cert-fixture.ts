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
  DEMO_ARTIST_COVERS,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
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

/** The shared demo artist (JOV-17950), so captures show a believable release. */
export const SCREEN_CERT_SMARTLINK_ARTIST_NAME =
  INTERNAL_DJ_DEMO_PERSONA.profile.displayName;

export const SCREEN_CERT_SMARTLINK_FIXTURE_CREATOR: FixtureCreator = {
  id: 'screen-cert-fixture-creator',
  userId: null,
  displayName: SCREEN_CERT_SMARTLINK_ARTIST_NAME,
  username: SCREEN_CERT_SMARTLINK_USERNAME,
  usernameNormalized: SCREEN_CERT_SMARTLINK_USERNAME,
  avatarUrl: INTERNAL_DJ_DEMO_PERSONA.profile.avatarSrc,
  settings: null,
  spotifyUrl: null,
  appleMusicUrl: null,
  youtubeUrl: null,
  musicbrainzId: null,
  isPublic: true,
  isClaimed: true,
};

const SCREEN_CERT_SMARTLINK_ARTWORK_URL = DEMO_ARTIST_COVERS.glassCoast;

function demoSearchUrl(base: string, query: string): string {
  return `${base}${encodeURIComponent(`${query} ${SCREEN_CERT_SMARTLINK_ARTIST_NAME}`)}`;
}

export const SCREEN_CERT_SMARTLINK_RELEASE_CONTENT: FixtureContent = {
  type: 'release',
  id: 'screen-cert-fixture-release',
  title: 'Glass Coast',
  slug: SCREEN_CERT_SMARTLINK_RELEASE_SLUG,
  artworkUrl: SCREEN_CERT_SMARTLINK_ARTWORK_URL,
  releaseDate: new Date('2026-06-19T00:00:00.000Z'),
  revealDate: null,
  providerLinks: [
    {
      providerId: 'spotify',
      url: demoSearchUrl('https://open.spotify.com/search/', 'Glass Coast'),
    },
    {
      providerId: 'apple_music',
      url: demoSearchUrl(
        'https://music.apple.com/us/search?term=',
        'Glass Coast'
      ),
    },
    {
      providerId: 'youtube_music',
      url: demoSearchUrl('https://music.youtube.com/search?q=', 'Glass Coast'),
    },
    {
      providerId: 'amazon_music',
      url: demoSearchUrl('https://music.amazon.com/search/', 'Glass Coast'),
    },
    {
      providerId: 'tidal',
      url: demoSearchUrl('https://listen.tidal.com/search?q=', 'Glass Coast'),
    },
    {
      providerId: 'deezer',
      url: demoSearchUrl('https://www.deezer.com/search/', 'Glass Coast'),
    },
  ],
  artworkSizes: null,
  metadata: null,
  releaseType: 'ep',
  totalTracks: 5,
  previewUrl: null,
  previewMetadata: null,
  releaseId: null,
  releaseSlug: null,
  releaseTitle: null,
  credits: undefined,
  primaryArtists: undefined,
  durationMs: 1_206_000,
  isrc: null,
  upc: null,
  trackNumber: null,
};

export const SCREEN_CERT_SMARTLINK_TRACK_CONTENT: FixtureContent = {
  ...SCREEN_CERT_SMARTLINK_RELEASE_CONTENT,
  type: 'track',
  id: 'screen-cert-fixture-track',
  title: 'Undertow',
  slug: SCREEN_CERT_SMARTLINK_TRACK_SLUG,
  releaseId: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.id,
  releaseSlug: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.slug,
  releaseTitle: SCREEN_CERT_SMARTLINK_RELEASE_CONTENT.title,
  durationMs: 238_000,
  trackNumber: 2,
};
