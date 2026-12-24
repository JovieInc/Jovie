import type {
  ProductShotManifest,
  ProductShotManifestEntry,
  ProductShotSpec,
  RenderedProductShot,
} from './product-shot-types';
import productShotManifest from './product-shots.manifest.json';
import { DESKTOP_PROFILE_READY_SELECTOR } from './profile-ready';

export type * from './product-shot-types';

/**
 * Product shots: composed marketing imagery rendered from real components.
 *
 * This extends the screenshot registry (`registry.ts`), it does not replace
 * it. A scenario captures a surface for the catalog; a shot is the one
 * product moment a marketing section shows. Each shot names a demo route that
 * renders the real component in a curated state with canary data, crops
 * tightly to one element, and records the source files that make it stale.
 *
 * Render: `pnpm --filter @jovie/web shots:render [--only <id>] [--stale]`
 * against a running demo-mode server. The renderer writes
 * `public/product-shots/<id>.{avif,webp}` and `product-shots.manifest.json`.
 * Guard: `scripts/invariants/art-direction/product-shots.mjs` fails when a
 * source file changes after the shot was rendered.
 *
 * Framing rules (shared by every shot):
 * - The pixels are the UI only. Frames, radius, hairline and shadow come from
 *   `<ProductShot>` in CSS on DS tokens, never baked into the image.
 * - One moment per shot: crop to the element, not the viewport.
 * - Rendered at 2x DPR; `displayWidth` is the largest CSS width it shows at.
 * - Dark first; a light variant is a separate shot id when a page needs it.
 */

export const PRODUCT_SHOT_MOBILE_SUFFIX = '--mobile';

export const PRODUCT_SHOT_DPR = 2;
export const PRODUCT_SHOT_PUBLIC_DIR = '/product-shots';

const DEMO = 'apps/web/components/features/demo';
const ONBOARDING =
  'apps/web/components/features/dashboard/organisms/onboarding';
const PROFILE = 'apps/web/components/features/profile';
const ONBOARDING_COPY =
  'apps/web/components/features/dashboard/organisms/onboarding-v2/shared/types.ts';
const AUDIENCE = 'apps/web/components/features/dashboard/audience';
const DEMO_ARTIST = 'apps/web/lib/demo-artist.ts';
const DEMO_RELEASES = 'apps/web/lib/demo-artist-releases.ts';
const RELEASE_LANDING = 'apps/web/app/r/[slug]/ReleaseLandingPage.tsx';
const PAY_QR = 'img.rounded-lg';
const AUDIENCE_CHART = '[data-testid="audience-overview-growth"]';
const STAGE = '[data-testid="onboarding-stage-framed"]';
// Rows paint a placeholder until each cover loads, and the header fills in
// after hydration.
const RELEASES_READY =
  'body:has([data-testid="new-release-header-trigger"]) [data-testid="releases-matrix"]:has([data-artwork-state="image"]):not(:has([data-artwork-fallback]))';
const RELEASES =
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases';

const PROFILE_PHONE_CROP = [
  '[data-testid="profile-compact-surface"] [data-testid="profile-identity-portrait"]',
  '[data-testid="profile-compact-surface"] [data-testid="profile-pac-featured-art"]',
] as const;

/**
 * Cropping to the whole card would scroll the portrait under the preview bar,
 * so reach past the cover to the title and Listen now, and stop above the
 * card's rounded bottom corners.
 */
const PROFILE_PHONE_PADDING = { top: 12, right: 32, bottom: 160, left: 32 };

export const PRODUCT_SHOTS = [
  {
    id: 'setup-claim-handle',
    title: 'Claim your handle',
    alt: 'Jovie onboarding with the handle tim entered after jov.ie/.',
    route: '/demo/showcase/onboarding-handle?profile=tim-white',
    // The real mobile layout at every width: at 1440 the desktop field is
    // 672px wide and the handle reads as a mostly empty pill.
    viewport: 'mobile',
    theme: 'dark',
    waitFor: '[data-testid="onboarding-handle-submit"]',
    crop: [`${STAGE} h1`, '[data-testid="onboarding-handle-submit"]'],
    // 16px sides keep the crop inside the stage's 24px corner radius
    // (stage edge x=16, heading x=37) so no frame arc shows; the bottom
    // balances the ~21px the heading's line box leaves above its caps
    // (blind critique 2026-10-29: 32 read bottom-heavy).
    padding: { top: 14, right: 16, bottom: 26, left: 16 },
    frame: 'bare',
    displayWidth: 358,
    sources: [
      'apps/web/lib/tim-white.ts',
      `${ONBOARDING}/OnboardingHandleStep.tsx`,
      ONBOARDING_COPY,
      `${DEMO}/DemoShowcaseSurface.tsx`,
      'apps/web/components/features/onboarding/OnboardingExperienceShell.tsx',
    ],
    placements: ['/artist-profiles', '/solutions/artists'],
  },
  {
    id: 'setup-connect-music',
    title: 'Connect your music',
    alt: 'Jovie onboarding asking the artist to find their music on Spotify.',
    route: '/demo/showcase/onboarding-dsp',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: '[data-testid="demo-showcase-onboarding-dsp"]',
    crop: [`${STAGE} h1`, `${STAGE} button:has-text("Skip For Now")`],
    padding: 40,
    frame: 'bare',
    displayWidth: 560,
    sources: [
      `${ONBOARDING}/OnboardingDspStep.tsx`,
      ONBOARDING_COPY,
      `${DEMO}/DemoShowcaseSurface.tsx`,
      'apps/web/components/features/onboarding/OnboardingExperienceShell.tsx',
    ],
    placements: ['/artist-profiles', '/solutions/artists'],
  },
  {
    id: 'setup-share-profile',
    title: 'Share your profile',
    alt: "The share sheet on Tim White's Jovie profile: Copy Link, Instagram Story, X and Threads.",
    route: '/demo/showcase/tim-white-profile?state=share',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: '[data-testid="profile-menu-drawer"]',
    crop: ['[data-testid="profile-menu-drawer"]'],
    // End below Threads: Email and the rounded corners sit right under it.
    padding: { top: 0, right: 0, bottom: -44, left: 0 },
    frame: 'bare',
    displayWidth: 382,
    sources: [
      `${DEMO}/DemoTimWhiteProfileSurface.tsx`,
      `${DEMO}/demo-profile-showcase-states.ts`,
      `${PROFILE}/ProfileUnifiedDrawer.tsx`,
      'apps/web/components/features/share/PublicShareMenu.tsx',
      'apps/web/components/features/home/homepage-profile-preview-fixture.ts',
    ],
    placements: ['/artist-profiles', '/solutions/artists'],
  },
  {
    id: 'profile-hero-desktop',
    title: 'Profile, release day',
    alt: "Tim White's Jovie profile on desktop leading with the new release.",
    route: '/demo/showcase/tim-white-profile?release=live',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: DESKTOP_PROFILE_READY_SELECTOR,
    crop: [
      '[data-testid="profile-desktop-cover"]',
      '[data-testid="profile-header"]',
      '[data-testid="profile-desktop-work"]',
    ],
    padding: { top: 12, right: 12, bottom: 12, left: 12 },
    frame: 'bare',
    displayWidth: 912,
    sources: [
      'apps/web/lib/tim-white.ts',
      'apps/web/components/features/home/home-surface-seed.ts',
      `${DEMO}/DemoTimWhiteProfileSurface.tsx`,
      `${DEMO}/demo-profile-showcase-states.ts`,
      'apps/web/components/features/home/homepage-profile-preview-fixture.ts',
      `${PROFILE}/templates/ProfileCompactTemplate.tsx`,
      `${PROFILE}/templates/ProfileDesktopSurface.tsx`,
    ],
    placements: ['/artist-profiles', '/solutions/artists'],
  },
  {
    id: 'notifications-signup',
    title: 'Notifications, sign-up open on the profile',
    alt: "Ivo Lindqvist's Jovie profile with Get updates open: an email field and Submit.",
    route: '/demo/showcase/public-profile?mode=subscribe',
    // Desktop viewport: the compact profile renders at its 428px phone width
    // there, which is the size the marketing phone shows it at.
    viewport: 'desktop',
    theme: 'dark',
    waitFor: '[data-testid="mobile-email-input"]',
    crop: ['[data-testid="profile-compact-surface"]'],
    frame: 'phone',
    displayWidth: 430,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      `${DEMO}/DemoPublicProfileSurface.tsx`,
      `${PROFILE}/templates/ProfileCompactTemplate.tsx`,
      `${PROFILE}/artist-notifications-cta/ProfileMobileNotificationsFlow.tsx`,
    ],
    placements: ['/artist-notifications'],
  },
  {
    id: 'notifications-audience',
    title: 'Notifications, the audience',
    alt: 'The Audience screen in Jovie: 1,204 people, 86 of them joined in the last 30 days, above a chart of steady growth.',
    route: '/demo/showcase/audience',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: '[data-testid="audience-overview-growth"]',
    // The count and the chart; the list of people stays out.
    crop: ['section[aria-labelledby="audience-overview-count"]'],
    // The screen's own margins, so the picture sits on its real surface.
    padding: { top: 20, right: 22, bottom: 24, left: 22 },
    frame: 'bare',
    displayWidth: 1168,
    mobile: {
      crop: ['section[aria-labelledby="audience-overview-count"]'],
      padding: { top: 20, right: 14, bottom: 24, left: 14 },
      displayWidth: 386,
    },
    sources: [
      `${DEMO}/DemoShowcaseSurface.tsx`,
      `${AUDIENCE}/AudienceOverview.tsx`,
      `${AUDIENCE}/AudienceOverview.fixtures.ts`,
      'apps/web/lib/audience/overview.ts',
    ],
    placements: ['/artist-notifications'],
  },
  {
    id: 'notifications-release-page',
    title: 'Notifications, one tap to listen',
    alt: 'The Jovie release page for Night Ferry by Ivo Lindqvist: Listen on Spotify is ready to tap, with Bandcamp and Apple Music either side.',
    route: '/demo/showcase/release-landing',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: '[data-testid="smart-link-artwork"]',
    // The title down to the service dial, wide enough for the page's own
    // cover light to fall off before the edge.
    crop: [
      '[data-testid="smart-link-artist-byline"]',
      '[data-testid="action-dial-listbox"]',
    ],
    padding: { top: 46, right: 82, bottom: 0, left: 82 },
    frame: 'bare',
    displayWidth: 554,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      `${DEMO}/DemoReleaseLandingSurface.tsx`,
      `${DEMO}/mock-release-data.ts`,
      RELEASE_LANDING,
    ],
    placements: ['/artist-notifications'],
  },
  {
    id: 'notifications-profile-home',
    title: 'Notifications, the profile they come back to',
    alt: "Ivo Lindqvist's Jovie profile: Get Updates, then the cover of the new release, Night Ferry.",
    route: '/demo/showcase/public-profile',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: '[data-testid="profile-pac-featured-art"]',
    // The mobile layout shows the whole card; the desktop phone card scrolls
    // and cut the release title's second line.
    crop: PROFILE_PHONE_CROP,
    padding: PROFILE_PHONE_PADDING,
    frame: 'phone',
    displayWidth: 430,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      `${DEMO}/DemoPublicProfileSurface.tsx`,
      `${PROFILE}/templates/ProfileCompactTemplate.tsx`,
      `${PROFILE}/pac/ProfilePacCard.tsx`,
    ],
    placements: ['/artist-notifications'],
  },
  {
    id: 'pay-profile-phone',
    title: 'The profile a payer lands on',
    alt: "Ivo Lindqvist's Jovie profile with Get Updates and his latest single, Night Ferry.",
    route: '/demo/showcase/public-profile',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: '[data-testid="profile-pac-featured-art"]',
    crop: PROFILE_PHONE_CROP,
    padding: PROFILE_PHONE_PADDING,
    frame: 'phone',
    displayWidth: 430,
    sources: [
      'apps/web/lib/demo-artist.ts',
      'apps/web/lib/demo-artist-releases.ts',
      `${DEMO}/DemoPublicProfileSurface.tsx`,
      `${PROFILE}/templates/ProfileCompactTemplate.tsx`,
      `${PROFILE}/pac/ProfilePacCard.tsx`,
    ],
    placements: ['/pay'],
  },
  {
    id: 'pay-qr-code',
    title: 'The pay QR code',
    alt: "The QR code for the artist's Jovie pay page, ready to download and print.",
    // The QR card alone: Pay shows it once an account is connected, and the
    // demo artist has none.
    route: '/demo/showcase/earnings?view=qr',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: PAY_QR,
    crop: [PAY_QR, 'p:has-text("Share your tip page") + p'],
    padding: { top: 20, right: 12, bottom: 8, left: 12 },
    frame: 'bare',
    displayWidth: 430,
    sources: [
      'apps/web/lib/demo-artist.ts',
      `${DEMO}/DemoShowcaseSurface.tsx`,
      'apps/web/components/features/dashboard/organisms/EarningsTab.tsx',
    ],
    placements: ['/pay'],
  },
  {
    id: 'pay-audience',
    title: 'Audience count and growth',
    alt: 'The Jovie Audience screen: 1,204 people, 86 joined in the last 30 days, and a chart of the audience growing.',
    route: '/demo/showcase/audience',
    viewport: 'desktop',
    theme: 'dark',
    waitFor: AUDIENCE_CHART,
    // Stops above the people list, which draws initials.
    crop: ['#audience-overview-count', AUDIENCE_CHART],
    padding: 20,
    frame: 'bare',
    displayWidth: 1200,
    sources: [
      `${DEMO}/DemoShowcaseSurface.tsx`,
      'apps/web/components/features/dashboard/audience/AudienceOverview.tsx',
      'apps/web/components/features/dashboard/audience/AudienceOverview.fixtures.ts',
    ],
    placements: ['/pay'],
  },
  {
    id: 'pay-audience-narrow',
    title: 'Audience count and growth, narrow',
    alt: 'The Jovie Audience screen: 1,204 people, 86 joined in the last 30 days, and a chart of the audience growing.',
    route: '/demo/showcase/audience',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: AUDIENCE_CHART,
    // Stops above the people list, which draws initials.
    crop: ['#audience-overview-count', AUDIENCE_CHART],
    padding: 14,
    frame: 'bare',
    displayWidth: 390,
    sources: [
      `${DEMO}/DemoShowcaseSurface.tsx`,
      'apps/web/components/features/dashboard/audience/AudienceOverview.tsx',
      'apps/web/components/features/dashboard/audience/AudienceOverview.fixtures.ts',
    ],
    placements: ['/pay'],
  },
  {
    id: 'product-releases-desktop',
    title: 'Releases',
    alt: "Ivo Lindqvist's Releases screen in Jovie: 10 releases, with Night Ferry first.",
    route: '/demo/showcase/released-catalog',
    fixedNow: '2026-12-23T18:00:00.000Z',
    viewport: 'desktop',
    viewportSize: { width: 1248, height: 800 },
    theme: 'dark',
    waitFor: RELEASES_READY,
    crop: ['[data-testid="app-shell-scroll"]'],
    // The whole shell from the page corner; the clip stops after the last row.
    padding: { top: 60, right: 8, bottom: 0, left: 260 },
    maxHeight: 512,
    frame: 'bare',
    displayWidth: 1248,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      'apps/web/components/features/demo/mock-release-data.ts',
      `${DEMO}/DemoReleasesExperience.tsx`,
      `${DEMO}/DemoAuthShell.tsx`,
      `${RELEASES}/ShellReleasesView.tsx`,
      `${RELEASES}/ShellReleaseRow.tsx`,
      `${RELEASES}/release-list-order.ts`,
    ],
    placements: ['/product'],
  },
  {
    id: 'product-releases-phone',
    title: 'Releases on a phone',
    alt: "Ivo Lindqvist's Releases screen in Jovie on a phone: 10 releases, with Night Ferry first.",
    route: '/demo/showcase/released-catalog',
    fixedNow: '2026-12-23T18:00:00.000Z',
    viewport: 'mobile',
    // The widest iPhone: every title and its type fit on one line.
    viewportSize: { width: 430, height: 932 },
    theme: 'dark',
    waitFor: RELEASES_READY,
    crop: [
      '[data-testid="dashboard-header"]',
      '[data-testid="releases-matrix"]',
    ],
    // Inside the panel's own hairline.
    padding: { top: -2, right: -2, bottom: 0, left: -2 },
    maxHeight: 486,
    frame: 'bare',
    displayWidth: 430,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      'apps/web/components/features/demo/mock-release-data.ts',
      `${DEMO}/DemoReleasesExperience.tsx`,
      `${RELEASES}/ShellReleasesView.tsx`,
      `${RELEASES}/ShellReleaseRow.tsx`,
      `${RELEASES}/release-list-order.ts`,
    ],
    placements: ['/product'],
  },
  {
    id: 'product-release-page-phone',
    title: 'Release page',
    alt: "Ivo Lindqvist's release page for Night Ferry, lit by its cover.",
    route: '/demo/showcase/release-landing',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: '[data-testid="action-dial"]',
    crop: ['[data-testid="demo-showcase-release-landing"]'],
    padding: { top: 0, right: -2, bottom: 0, left: -2 },
    // Cover, title and artist; stops above the service dial.
    maxHeight: 480,
    frame: 'bare',
    displayWidth: 386,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      `${DEMO}/DemoReleaseLandingSurface.tsx`,
      RELEASE_LANDING,
    ],
    placements: ['/product'],
  },
  {
    id: 'product-profile-phone',
    title: 'Profile, release day',
    alt: "Ivo Lindqvist's Jovie profile with Night Ferry featured first and a Get Updates button.",
    route: '/demo/showcase/public-profile',
    viewport: 'mobile',
    theme: 'dark',
    waitFor: '[data-testid="profile-pac-featured-art"]',
    crop: ['[data-testid="profile-compact-surface"]'],
    // Inside the surface's own hairline.
    padding: { top: 0, right: -1, bottom: 0, left: -1 },
    // Through the featured release's title and artist.
    maxHeight: 741,
    frame: 'bare',
    displayWidth: 386,
    sources: [
      DEMO_ARTIST,
      DEMO_RELEASES,
      `${DEMO}/DemoPublicProfileSurface.tsx`,
      `${PROFILE}/templates/ProfileCompactTemplate.tsx`,
      `${PROFILE}/ProfileHomeRail.tsx`,
    ],
    placements: ['/product'],
  },
] as const satisfies readonly ProductShotSpec[];

export type ProductShotId = (typeof PRODUCT_SHOTS)[number]['id'];
export type ProductShotImage = RenderedProductShot<ProductShotId>;

const MANIFEST = productShotManifest as ProductShotManifest;

export function getProductShotSpec(id: string): ProductShotSpec | null {
  return PRODUCT_SHOTS.find(shot => shot.id === id) ?? null;
}

export function getProductShotManifestEntry(
  id: string
): ProductShotManifestEntry | null {
  return Object.hasOwn(MANIFEST.shots, id) ? MANIFEST.shots[id] : null;
}

/** Resolves a rendered shot. Throws when it is unregistered or unrendered. */
export function getProductShot(id: ProductShotId): ProductShotImage {
  const spec = getProductShotSpec(id);
  if (!spec) throw new Error(`Unknown product shot: ${id}`);
  const entry = getProductShotManifestEntry(id);
  if (!entry) {
    throw new Error(
      `Product shot ${id} has not been rendered; run pnpm --filter @jovie/web shots:render --only ${id}`
    );
  }
  return {
    id,
    alt: spec.alt,
    frame: spec.frame,
    ...resolveRendered(id, entry),
    mobile: spec.mobile ? resolveMobile(id) : null,
  };
}

function resolveRendered(fileId: string, entry: ProductShotManifestEntry) {
  const version = entry.sourceHash.slice(0, 12);
  const base = `${PRODUCT_SHOT_PUBLIC_DIR}/${fileId}`;
  const dpr = entry.capture?.dpr ?? PRODUCT_SHOT_DPR;
  return {
    avif: `${base}.avif?v=${version}`,
    webp: `${base}.webp?v=${version}`,
    width: Math.round(entry.width / dpr),
    height: Math.round(entry.height / dpr),
  };
}

function resolveMobile(id: string) {
  const fileId = `${id}${PRODUCT_SHOT_MOBILE_SUFFIX}`;
  const entry = getProductShotManifestEntry(fileId);
  if (!entry) {
    throw new Error(
      `Product shot ${fileId} has not been rendered; run pnpm --filter @jovie/web shots:render --only ${id}`
    );
  }
  return resolveRendered(fileId, entry);
}
