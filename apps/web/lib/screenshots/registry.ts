import { ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER } from '@/data/artistProfilePageOrder';
import { getCanonicalSurfaceForScreenshotId } from '@/lib/canonical-surfaces';
import screenshotCatalogManifest from '../../screenshot-catalog/current/manifest.json';
import { DESKTOP_PROFILE_READY_SELECTOR } from './profile-ready';
import type {
  ScreenshotConsumer,
  ScreenshotGroup,
  ScreenshotScenario,
} from './types';

export const SCREENSHOT_VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const;

/**
 * Top safe-area inset for mobile captures (Dynamic Island iPhones: 59px).
 * Marketing phone frames draw an island over the screen; without the inset
 * the profile's `env(safe-area-inset-top)` padding resolves to 0 and content
 * sits under the island. The bottom stays 0: frames draw no home indicator,
 * and a bottom inset shrinks the scroll area enough to clip the last card.
 */
export const SCREENSHOT_MOBILE_SAFE_AREA = {
  top: 59,
  bottom: 0,
  left: 0,
  right: 0,
} as const;

export const GROUP_LABELS: Record<ScreenshotGroup, string> = {
  marketing: 'Marketing',
  onboarding: 'Onboarding',
  dashboard: 'Dashboard',
  settings: 'Settings',
  'public-profile': 'Public Profile',
};

const ADMIN_ONLY = ['admin'] as const satisfies readonly ScreenshotConsumer[];
const ADMIN_AND_INVESTOR = [
  'admin',
  'investor-ready',
] as const satisfies readonly ScreenshotConsumer[];
const ADMIN_MARKETING_AND_INVESTOR = [
  'admin',
  'marketing-export',
  'investor-ready',
] as const satisfies readonly ScreenshotConsumer[];

const ARTIST_PROFILE_SECTION_SCREENSHOT_SCENARIOS =
  ARTIST_PROFILE_SECTION_SCREENSHOT_ORDER.map(section => {
    const selector = `[data-testid="${section.testId}"]`;

    return {
      id: section.screenshotScenarioId,
      title: `Artist Profile ${section.label} Section`,
      route: '/artist-profiles',
      waitFor: selector,
      captureTarget: 'locator' as const,
      captureSelector: selector,
      reducedMotion:
        section.screenshotScenarioId ===
        'artist-profile-capture-section-desktop',
    };
  });

interface ScreenshotScenarioInput
  extends Omit<
    ScreenshotScenario,
    'fullPage' | 'groupLabel' | 'theme' | 'viewport'
  > {
  readonly fullPage?: boolean;
  readonly theme?: ScreenshotScenario['theme'];
  readonly viewport?: ScreenshotScenario['viewport'];
}

type ScreenshotScenarioSeed = Omit<
  ScreenshotScenarioInput,
  'consumers' | 'group'
>;

function defineScenario({
  fullPage = false,
  theme = 'dark',
  viewport = 'desktop',
  ...scenario
}: ScreenshotScenarioInput): ScreenshotScenario {
  const canonicalSurface = getCanonicalSurfaceForScreenshotId(scenario.id);

  return {
    ...scenario,
    groupLabel: GROUP_LABELS[scenario.group],
    canonicalSurfaceId: canonicalSurface?.id,
    canonicalSurfaceLabel: canonicalSurface?.label,
    canonicalSurfaceReviewRoute: canonicalSurface?.reviewRoute,
    viewport,
    theme,
    fullPage,
  };
}

function defineScenarios(
  group: ScreenshotGroup,
  consumers: readonly ScreenshotConsumer[],
  scenarios: readonly ScreenshotScenarioSeed[]
): readonly ScreenshotScenario[] {
  return scenarios.map(scenario =>
    defineScenario({
      ...scenario,
      group,
      consumers,
    })
  );
}

const TIM_WHITE_PROFILE_MOBILE_WAIT_FOR =
  '[data-testid="demo-showcase-tim-white-profile"]';

interface TimWhiteProfileMobileVariant {
  readonly slug: string;
  readonly title: string;
  readonly queryKey: 'mode' | 'release';
  readonly featureFocus?: ScreenshotScenario['featureFocus'];
}

/**
 * Build a tim-white-profile mobile scenario seed. The mode/release variants
 * all share the same waitFor selector + mobile viewport — only the slug
 * (driving id, title, URL query, and exported phone screenshot path) differs.
 *
 * Variants that render a visible audio player declare a unique `playerTimestamp`
 * so the invariant test can enforce that no two player screenshots look identical.
 */
function timWhiteProfileMobile(
  variant: TimWhiteProfileMobileVariantWithTimestamp
): ScreenshotScenarioSeed {
  const { slug, title, queryKey, playerTimestamp, featureFocus } = variant;
  return {
    id: `tim-white-profile-${slug}-mobile`,
    title: `Tim White Profile — ${title}`,
    route: `/demo/showcase/tim-white-profile?${queryKey}=${slug}`,
    waitFor: TIM_WHITE_PROFILE_MOBILE_WAIT_FOR,
    viewport: 'mobile',
    publicExportPath: `tim-white-profile-${slug}-phone.png`,
    ...(playerTimestamp !== undefined && { playerTimestamp }),
    ...(featureFocus !== undefined && { featureFocus }),
  };
}

/**
 * Extended variant with an optional player timestamp.
 *
 * Any mode that renders a visible audio player must declare a unique timestamp
 * so the invariant test can verify no two player screenshots look identical.
 * Format: "M:SS" matching the Jovie player display.
 */
interface TimWhiteProfileMobileVariantWithTimestamp
  extends TimWhiteProfileMobileVariant {
  readonly playerTimestamp?: string;
}

const TIM_WHITE_PROFILE_MOBILE_VARIANTS: readonly TimWhiteProfileMobileVariantWithTimestamp[] =
  [
    {
      slug: 'listen',
      title: 'Listen',
      queryKey: 'mode',
      playerTimestamp: '1:24',
    },
    { slug: 'tour', title: 'Tour', queryKey: 'mode' },
    {
      slug: 'pay',
      title: 'Pay',
      queryKey: 'mode',
      playerTimestamp: '2:47',
      featureFocus: {
        label: 'Pay with Venmo',
        // The Venmo pay CTA and custom-amount control in the pay sheet —
        // verified against tim-white-profile-pay-phone.png.
        region: { x: 4, y: 80, width: 92, height: 15 },
      },
    },
    {
      slug: 'live',
      title: 'Latest Release',
      queryKey: 'release',
      playerTimestamp: '0:38',
    },
    {
      slug: 'subscribe',
      title: 'Subscribe',
      queryKey: 'mode',
      playerTimestamp: '3:12',
    },
    { slug: 'contact', title: 'Contact', queryKey: 'mode' },
  ];

const IVO_PROFILE_ROUTE = '/demo/showcase/tim-white-profile?archetype=ivo';
const HANDLE_STEP_SELECTOR =
  '[data-testid="onboarding-stage-framed"] div:has(> form)';

/**
 * Every picture on /artist-profiles (JOV-17949): the shared demo artist
 * (lib/demo-artist.ts) on the real public profile and the real setup step.
 */
const ARTIST_PROFILES_PAGE_SCENARIOS: readonly ScreenshotScenarioSeed[] = [
  ...(
    [
      ['release', 'Song Out Now', 'release=live'],
      ['upcoming', 'Before Release Day', 'release=presave'],
      ['shows', 'On Tour', 'mode=tour'],
      ['pay', 'Direct Support', 'mode=pay'],
      ['music', 'Music', 'mode=listen'],
    ] as const
  ).map(([slug, title, query]) => ({
    id: `demo-artist-profile-${slug}-mobile`,
    title: `Demo Artist Profile — ${title}`,
    route: `${IVO_PROFILE_ROUTE}&${query}`,
    waitFor: '[data-testid="profile-compact-shell"]',
    viewport: 'mobile' as const,
    reducedMotion: true,
    // A sheet opened by URL starts with a keyboard focus ring; a tap does not.
    interaction: 'clear-focus' as const,
    // Show dates read against today: recapture with this week's clock.
    fixedNow: 'capture-week' as const,
    publicExportPath: `demo-artist-profile-${slug}-phone.png`,
  })),
  {
    id: 'demo-artist-profile-signup-mobile',
    title: 'Demo Artist Profile — Get Updates Sheet',
    route: `${IVO_PROFILE_ROUTE}&mode=subscribe`,
    waitFor: '[data-testid="profile-mobile-notifications-flow"]',
    captureTarget: 'locator',
    captureSelector: '[data-testid="profile-mobile-notifications-flow"]',
    viewport: 'mobile',
    publicExportPath: 'demo-artist-profile-signup.png',
  },
  {
    id: 'demo-artist-profile-desktop',
    title: 'Demo Artist Profile — Desktop',
    route: `${IVO_PROFILE_ROUTE}&release=live`,
    waitFor: DESKTOP_PROFILE_READY_SELECTOR,
    captureTarget: 'locator',
    captureSelector: '[data-testid="profile-desktop-content"]',
    fixedNow: 'capture-week',
    publicExportPath: 'demo-artist-profile-desktop.png',
  },
  {
    id: 'demo-artist-handle-desktop',
    title: 'Demo Artist — Choose Your Handle',
    route: '/demo/showcase/onboarding-handle',
    waitFor: '[data-testid="onboarding-handle-submit"]',
    captureTarget: 'locator',
    captureSelector: HANDLE_STEP_SELECTOR,
    publicExportPath: 'demo-artist-handle-desktop.png',
  },
  {
    id: 'demo-artist-handle-mobile',
    title: 'Demo Artist — Choose Your Handle On A Phone',
    route: '/demo/showcase/onboarding-handle',
    waitFor: '[data-testid="onboarding-handle-submit"]',
    captureTarget: 'locator',
    captureSelector: HANDLE_STEP_SELECTOR,
    viewport: 'mobile',
    publicExportPath: 'demo-artist-handle-phone.png',
  },
];

// Every /demo or /exp pathname below must also be listed in
// PRODUCT_SCREENSHOT_CAPTURE_PAGE_PATHS. Screenshot CI serves a production
// build, and the proxy 404s any other debug route.
export const SCREENSHOT_SCENARIOS: readonly ScreenshotScenario[] = [
  ...defineScenarios('marketing', ADMIN_AND_INVESTOR, [
    {
      id: 'marketing-home-desktop',
      title: 'Homepage',
      route: '/',
      waitFor: 'main',
    },
    {
      id: 'release-landing-desktop',
      title: 'Release Landing Page',
      route: '/demo/showcase/release-landing',
      waitFor: '[data-testid="demo-showcase-release-landing"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-showcase-release-landing"]',
      publicExportPath: 'release-landing-desktop.png',
    },
    {
      id: 'artist-spec-audience-quality-desktop',
      title: 'Artist Spec — Audience Quality',
      route: '/demo/showcase/settings?capture=quality',
      waitFor: '[data-testid="demo-settings-audience-quality-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-settings-audience-quality-capture"]',
      publicExportPath: 'artist-spec-audience-quality-desktop.png',
    },
    {
      id: 'artist-spec-opinionated-design-mobile',
      title: 'Artist Spec — Opinionated Design',
      route: '/demo/showcase/tim-white-profile',
      waitFor: '[data-testid="profile-compact-shell"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="profile-compact-shell"]',
      viewport: 'mobile',
      publicExportPath: 'artist-spec-opinionated-design-mobile.png',
    },
    {
      id: 'artist-spec-creator-menu-mobile',
      title: 'Artist Spec — Creator Activation',
      route: '/demo/showcase/release-landing?capture=creator-menu',
      waitFor: '[data-testid="demo-release-creator-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-release-creator-capture"]',
      viewport: 'mobile',
      publicExportPath: 'artist-spec-creator-menu-mobile.png',
    },
    {
      id: 'artist-spec-press-assets-mobile',
      title: 'Artist Spec — Press Assets',
      route: '/demo/showcase/tim-white-profile?mode=about&capture=press-assets',
      waitFor: '[data-testid="demo-press-assets-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-press-assets-capture"]',
      viewport: 'mobile',
      publicExportPath: 'artist-spec-press-assets-mobile.png',
    },
    ...ARTIST_PROFILE_SECTION_SCREENSHOT_SCENARIOS,
    {
      id: 'tim-white-profile-mock-home-mobile',
      title: 'Tim White Profile — Mock Home',
      route: '/demo/showcase/tim-white-profile?state=mock-home',
      waitFor: '[data-testid="homepage-phone-state-mock-home"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="homepage-phone-state-mock-home"]',
      viewport: 'mobile',
    },
  ]),
  defineScenario({
    group: 'marketing',
    consumers: ADMIN_MARKETING_AND_INVESTOR,
    id: 'tim-white-profile-live-desktop',
    title: 'Tim White Profile — Latest Release Desktop',
    route: '/demo/showcase/tim-white-profile?release=live',
    waitFor: DESKTOP_PROFILE_READY_SELECTOR,
    publicExportPath: 'tim-white-profile-live-desktop.png',
  }),
  ...defineScenarios('marketing', ADMIN_AND_INVESTOR, [
    {
      id: 'tim-white-profile-mainstream-desktop',
      title: 'Tim White Profile — Mainstream Desktop',
      route: '/demo/showcase/tim-white-profile?archetype=mainstream',
      waitFor: DESKTOP_PROFILE_READY_SELECTOR,
      publicExportPath: 'tim-white-profile-mainstream-desktop.png',
    },
    {
      id: 'tim-white-profile-sparse-mobile',
      title: 'Tim White Profile — Sparse Mobile',
      route: '/demo/showcase/tim-white-profile?archetype=sparse',
      waitFor: '[data-testid="demo-showcase-tim-white-profile"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-sparse-phone.png',
    },
    {
      id: 'tim-white-profile-video-mobile',
      title: 'Tim White Profile — Music Video',
      route: '/demo/showcase/tim-white-profile?release=video',
      waitFor: '[data-testid="demo-showcase-tim-white-profile"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-video-phone.png',
    },
    {
      id: 'tim-white-profile-playlist-fallback-mobile',
      title: 'Tim White Profile — Playlist Fallback',
      route: '/demo/showcase/tim-white-profile?state=playlist-fallback',
      waitFor: '[data-testid="demo-showcase-tim-white-profile-state"]',
      viewport: 'mobile',
    },
    {
      id: 'tim-white-profile-listen-fallback-mobile',
      title: 'Tim White Profile — Listen Fallback',
      route: '/demo/showcase/tim-white-profile?state=listen-fallback',
      waitFor: '[data-testid="demo-showcase-tim-white-profile-state"]',
      viewport: 'mobile',
    },
  ]),
  ...defineScenarios('marketing', ADMIN_MARKETING_AND_INVESTOR, [
    // Profile-state crops for /artist-profiles "The profile in action":
    // one idea per shot, captured as the real component that changes per
    // state (no repeated identity header, nothing clipped mid-element).
    {
      id: 'profile-state-release-mobile',
      title: 'Profile State — Release First',
      route: '/demo/showcase/tim-white-profile?release=live',
      waitFor: '[data-testid="profile-pac"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="profile-pac"]',
      viewport: 'mobile',
      publicExportPath: 'profile-state-release.png',
    },
    {
      id: 'profile-state-shows-mobile',
      title: 'Profile State — Upcoming Shows',
      route: '/demo/showcase/tim-white-profile?mode=tour',
      waitFor: '[data-testid="profile-events-card"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="profile-events-card"]',
      viewport: 'mobile',
      // Show dates read against today: recapture with this week's clock.
      fixedNow: 'capture-week',
      publicExportPath: 'profile-state-shows.png',
    },
    {
      id: 'profile-state-capture-mobile',
      title: 'Profile State — Audience Capture',
      route: '/demo/showcase/tim-white-profile?mode=subscribe',
      waitFor: '[data-testid="profile-mobile-notifications-flow"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="profile-mobile-notifications-flow"]',
      viewport: 'mobile',
      publicExportPath: 'profile-state-capture.png',
    },
    ...ARTIST_PROFILES_PAGE_SCENARIOS,
    ...TIM_WHITE_PROFILE_MOBILE_VARIANTS.map(timWhiteProfileMobile),
    {
      id: 'tim-white-profile-tour-nearby-mobile',
      title: 'Tim White Profile — Nearby Tour',
      route: '/demo/showcase/tim-white-profile?state=tour-nearby',
      waitFor: '[data-testid="demo-showcase-tim-white-profile-state"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-tour-nearby-phone.png',
    },
    {
      id: 'tim-white-profile-alerts-fallback-mobile',
      title: 'Tim White Profile — Alerts Fallback',
      route: '/demo/showcase/tim-white-profile?state=alerts-fallback',
      waitFor: '[data-testid="profile-identity-get-updates"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-alerts-fallback-phone.png',
    },
    {
      // JOV-14241: empty Events is hidden on the live profile. The demo
      // showcase still opens the tour drawer empty branch for catalog stills.
      id: 'tim-white-profile-events-empty-mobile',
      title: 'Tim White Profile — Events Empty',
      route: '/demo/showcase/tim-white-profile?state=events-empty',
      viewport: 'mobile',
      waitFor: '[data-testid="demo-showcase-tim-white-profile-state"]',
      publicExportPath: 'tim-white-profile-events-empty-phone.png',
    },
    {
      id: 'tim-white-profile-more-menu-mobile',
      title: 'Tim White Profile — More Menu',
      route: '/demo/showcase/tim-white-profile?state=more-menu',
      waitFor: '[data-testid="profile-menu-drawer"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-more-menu-phone.png',
    },
    {
      id: 'tim-white-profile-presave-mobile',
      title: 'Tim White Profile — Presave Countdown',
      route: '/demo/showcase/tim-white-profile?release=presave',
      waitFor: '[data-testid="demo-showcase-tim-white-profile"]',
      viewport: 'mobile',
      publicExportPath: 'tim-white-profile-presave-phone.png',
      fixedNow: '2026-04-15T12:00:00.000Z',
    },
    {
      // Homepage hero product shot. The template identity (jov.ie/you,
      // monogram avatar, abstract release art) keeps every person off `/`.
      id: 'template-profile-live-mobile',
      title: 'Template Profile — Latest Release',
      // Locator crop of the top of the screen (identity, links, featured
      // release); the tab bar and the empty run above it stay out of frame.
      route: '/demo/showcase/tim-white-profile?archetype=template&capture=hero',
      waitFor: '[data-testid="demo-template-hero-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-template-hero-capture"]',
      viewport: 'mobile',
      publicExportPath: 'template-profile-live-phone.png',
    },
    {
      id: 'release-presave-mobile',
      title: 'Release Presave Mobile',
      route: '/demo/showcase/release-presave',
      waitFor: '[data-testid="demo-showcase-release-presave"]',
      viewport: 'mobile',
      publicExportPath: 'release-deep-end-phone.png',
    },
    {
      id: 'release-landing-mobile',
      title: 'Release Landing Mobile',
      route: '/demo/showcase/release-landing',
      waitFor: '[data-testid="demo-showcase-release-landing"]',
      viewport: 'mobile',
      publicExportPath: 'release-take-me-over-phone.png',
    },
    {
      id: 'release-tasks-desktop',
      title: 'Release Tasks',
      route: '/demo/showcase/release-tasks',
      waitFor: '[data-testid="demo-showcase-release-tasks"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-showcase-release-tasks"]',
      publicExportPath: 'release-tasks-active.png',
    },
    {
      id: 'artist-spec-geo-insights-desktop',
      title: 'Artist Spec — Geo Insights',
      route: '/demo/audience?capture=geo',
      waitFor: '[data-testid="demo-audience-capture-geo"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-audience-capture-geo"]',
      publicExportPath: 'artist-spec-geo-insights-desktop.png',
    },
    {
      id: 'artist-spec-tracked-links-desktop',
      title: 'Artist Spec — UTM Builder',
      route: '/demo/showcase/release-tracked-links',
      waitFor: '[data-testid="demo-release-tracked-links-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-release-tracked-links-capture"]',
      publicExportPath: 'artist-spec-tracked-links-desktop.png',
    },
    {
      id: 'artist-spec-sync-settings-desktop',
      title: 'Artist Spec — Sync Settings',
      route: '/demo/showcase/settings?capture=sync',
      waitFor: '[data-testid="demo-settings-sync-capture"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="demo-settings-sync-capture"]',
      publicExportPath: 'artist-spec-sync-settings-desktop.png',
    },
  ]),
  ...defineScenarios('dashboard', ADMIN_MARKETING_AND_INVESTOR, [
    {
      id: 'design-studio-music-ai-command-desktop',
      title: 'Design Studio — Music AI Command Surface',
      route: '/demo/showcase/music-ai-command',
      waitFor: '[data-testid="demo-showcase-music-ai-command"]',
      publicExportPath: 'design-studio-music-ai-command.png',
    },
    {
      id: 'design-studio-shell-lyrics-desktop',
      title: 'Design Studio — Lyrics View',
      route: '/demo/showcase/shell-lyrics',
      waitFor: '[data-testid="demo-showcase-shell-lyrics"]',
      publicExportPath: 'design-studio-shell-lyrics.png',
    },
    {
      id: 'design-studio-shell-library-desktop',
      title: 'Design Studio — Library View',
      route: '/demo/showcase/shell-library',
      waitFor: '[data-testid="demo-showcase-shell-library"]',
      publicExportPath: 'design-studio-shell-library.png',
    },
    {
      id: 'design-studio-shell-track-desktop',
      title: 'Design Studio — Track View',
      route: '/demo/showcase/shell-track',
      waitFor: '[data-testid="demo-showcase-shell-track"]',
      publicExportPath: 'design-studio-shell-track.png',
    },
    {
      id: 'dashboard-releases-desktop',
      title: 'Releases Dashboard',
      route: '/demo',
      waitFor: '[data-testid="releases-matrix"]',
      publicExportPath: 'releases-dashboard-full.png',
      playerTimestamp: '1:18',
      fixedNow: '2026-06-12T16:00:00.000Z',
    },
    {
      id: 'dashboard-releases-sidebar-desktop',
      title: 'Releases With Sidebar',
      route: '/demo',
      waitFor: '[data-testid="release-sidebar"]',
      interaction: 'open-first-release-dsps',
      publicExportPath: 'releases-dashboard-sidebar.png',
      playerTimestamp: '1:42',
      fixedNow: '2026-06-12T16:00:00.000Z',
    },
    {
      id: 'dashboard-release-sidebar-detail-desktop',
      title: 'Release Sidebar Detail',
      route: '/demo',
      waitFor: '[data-testid="release-sidebar"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="release-sidebar"]',
      interaction: 'open-first-release',
      publicExportPath: 'release-sidebar-detail.png',
    },
    {
      id: 'dashboard-release-sidebar-platforms-desktop',
      title: 'Release Sidebar Platforms',
      route: '/demo',
      waitFor: '[data-testid="release-tabbed-card"]',
      captureTarget: 'locator',
      captureSelector: '[data-testid="release-tabbed-card"]',
      interaction: 'open-first-release-dsps',
      publicExportPath: 'release-sidebar-platforms.png',
    },
    {
      id: 'dashboard-audience-desktop',
      title: 'Audience CRM',
      route: '/demo/audience',
      waitFor: 'table, [role="grid"], [data-testid="unified-table"]',
      publicExportPath: 'audience-crm.png',
      playerTimestamp: '0:56',
    },
  ]),
  ...defineScenarios('dashboard', ADMIN_AND_INVESTOR, [
    {
      id: 'dashboard-analytics-desktop',
      title: 'Analytics Overview',
      route: '/demo/showcase/analytics',
      waitFor: '[data-testid="demo-showcase-analytics"]',
      playerTimestamp: '2:06',
    },
  ]),
  // Demo-only showcases: no signed-in route renders DashboardPay or
  // GroupedLinksManager, so these stay internal and never reach investor
  // exports (signed-in audit TRU-01).
  ...defineScenarios('dashboard', ADMIN_ONLY, [
    {
      id: 'dashboard-earnings-desktop',
      title: 'Earnings Overview',
      route: '/demo/showcase/earnings',
      waitFor: '[data-testid="demo-showcase-earnings"]',
      playerTimestamp: '0:32',
    },
  ]),
  ...defineScenarios('settings', ADMIN_ONLY, [
    {
      id: 'settings-profile-desktop',
      title: 'Artist Profile Settings',
      route: '/demo/showcase/settings',
      waitFor: '[data-testid="demo-showcase-settings"]',
    },
    {
      id: 'settings-links-desktop',
      title: 'Links Manager',
      route: '/demo/showcase/links',
      waitFor: '[data-testid="demo-showcase-links"]',
    },
  ]),
  ...defineScenarios('onboarding', ADMIN_AND_INVESTOR, [
    {
      id: 'onboarding-handle-desktop',
      title: 'Onboarding Handle Step',
      route: '/demo/showcase/onboarding-handle?profile=tim-white',
      waitFor: '#handle-input',
    },
    {
      id: 'onboarding-dsp-desktop',
      title: 'Onboarding DSP Step',
      route: '/demo/showcase/onboarding-dsp',
      waitFor: '[data-testid="spotify-link-input"]',
    },
    {
      id: 'onboarding-profile-review-desktop',
      title: 'Onboarding Profile Review',
      route: '/demo/showcase/onboarding-profile-review',
      waitFor: 'text=Continue to Dashboard',
    },
  ]),
  ...defineScenarios('public-profile', ADMIN_MARKETING_AND_INVESTOR, [
    {
      id: 'public-profile-desktop',
      title: 'Public Profile',
      route: '/demo/showcase/public-profile',
      // Desktop marketing captures (tim-white live/mainstream + public
      // profile) wait for whichever profile surface is visible at 1440px.
      waitFor: DESKTOP_PROFILE_READY_SELECTOR,
      publicExportPath: 'profile-desktop.png',
    },
    {
      id: 'public-profile-mobile',
      title: 'Public Profile Mobile',
      route: '/demo/showcase/public-profile',
      waitFor: '[data-testid="demo-showcase-public-profile"]',
      viewport: 'mobile',
      publicExportPath: 'profile-phone.png',
    },
  ]),
] as const;

export const SCREENSHOT_SCENARIO_IDS = new Set(
  SCREENSHOT_SCENARIOS.map(scenario => scenario.id)
);

export function getScreenshotScenario(id: string): ScreenshotScenario | null {
  return SCREENSHOT_SCENARIOS.find(scenario => scenario.id === id) ?? null;
}

export function getScreenshotFeatureFocus(
  id: string
): ScreenshotScenario['featureFocus'] | null {
  return getScreenshotScenario(id)?.featureFocus ?? null;
}

const PUBLIC_EXPORT_URL_PREFIX = '/product-screenshots';

const PUBLIC_EXPORT_VERSION_BY_ID = new Map(
  (
    screenshotCatalogManifest as readonly {
      readonly capturedAt?: string;
      readonly gitSha?: string | null;
      readonly id?: string;
      readonly publicExportPath?: string;
    }[]
  ).flatMap(entry => {
    if (!entry.id || !entry.publicExportPath) return [];
    const versionSource = entry.gitSha ?? entry.capturedAt;
    if (!versionSource) return [];
    const version = versionSource.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
    return version ? [[entry.id, version] as const] : [];
  })
);

function getPublicExportUrl(scenario: ScreenshotScenario) {
  if (!scenario.publicExportPath) {
    throw new Error(
      `Screenshot scenario ${scenario.id} has no publicExportPath`
    );
  }
  const baseUrl = `${PUBLIC_EXPORT_URL_PREFIX}/${scenario.publicExportPath}`;
  const version = PUBLIC_EXPORT_VERSION_BY_ID.get(scenario.id);
  return version ? `${baseUrl}?v=${version}` : baseUrl;
}

/**
 * Actual PNG dimensions for every published export. Source of truth: the PNG
 * IHDR header on disk. Locator-captured scenarios have non-retina dimensions
 * (smaller than viewport×2) — advertising the wrong size to next/image distorts
 * aspect ratios and degrades the image optimizer. Regenerate via:
 *   pnpm tsx scripts/print-screenshot-dimensions.ts
 */
const PUBLIC_EXPORT_DIMENSIONS: Record<
  string,
  { readonly width: number; readonly height: number }
> = {
  'artist-spec-audience-quality-desktop.png': { width: 1682, height: 876 },
  'artist-spec-creator-menu-mobile.png': { width: 680, height: 528 },
  'artist-spec-geo-insights-desktop.png': { width: 720, height: 1690 },
  'artist-spec-opinionated-design-mobile.png': { width: 780, height: 1688 },
  'artist-spec-press-assets-mobile.png': { width: 700, height: 648 },
  'artist-spec-sync-settings-desktop.png': { width: 1442, height: 1120 },
  'artist-spec-tracked-links-desktop.png': { width: 1840, height: 948 },
  'audience-crm.png': { width: 2880, height: 1800 },
  'demo-artist-handle-desktop.png': { width: 1344, height: 436 },
  'demo-artist-handle-phone.png': { width: 632, height: 410 },
  'demo-artist-profile-desktop.png': { width: 2388, height: 902 },
  'demo-artist-profile-music-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-pay-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-release-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-shows-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-signup.png': { width: 716, height: 788 },
  'demo-artist-profile-upcoming-phone.png': { width: 780, height: 1688 },
  'profile-desktop.png': { width: 2880, height: 1800 },
  'profile-phone.png': { width: 780, height: 1688 },
  'profile-state-capture.png': { width: 716, height: 824 },
  'profile-state-release.png': { width: 716, height: 640 },
  'profile-state-shows.png': { width: 716, height: 1366 },
  'release-deep-end-phone.png': { width: 780, height: 1688 },
  'release-landing-desktop.png': { width: 2880, height: 1800 },
  'release-sidebar-detail.png': { width: 776, height: 1690 },
  'release-sidebar-platforms.png': { width: 772, height: 474 },
  'release-take-me-over-phone.png': { width: 780, height: 1688 },
  'release-tasks-active.png': { width: 1624, height: 1428 },
  'releases-dashboard-full.png': { width: 2880, height: 1800 },
  'releases-dashboard-sidebar.png': { width: 2880, height: 1800 },
  'template-profile-live-phone.png': { width: 780, height: 1264 },
  'tim-white-profile-contact-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-listen-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-live-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-pay-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-presave-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-subscribe-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-tour-phone.png': { width: 780, height: 1688 },
  'tim-white-profile-video-phone.png': { width: 780, height: 1688 },
};

export interface MarketingExportImage {
  readonly publicUrl: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

export function getMarketingExportScenarios(): readonly ScreenshotScenario[] {
  return SCREENSHOT_SCENARIOS.filter(scenario =>
    scenario.consumers.includes('marketing-export')
  );
}

export function getMarketingExportImage(id: string): MarketingExportImage {
  const scenario = getScreenshotScenario(id);
  if (!scenario) {
    throw new Error(`Unknown screenshot scenario: ${id}`);
  }
  if (!scenario.consumers.includes('marketing-export')) {
    throw new Error(
      `Screenshot scenario ${id} is not tagged 'marketing-export'`
    );
  }
  if (!scenario.publicExportPath) {
    throw new Error(`Screenshot scenario ${id} has no publicExportPath`);
  }
  const known = PUBLIC_EXPORT_DIMENSIONS[scenario.publicExportPath];
  // Locator captures crop to a sub-region of the viewport — their dimensions
  // are arbitrary, not viewport×2. Fail loudly instead of silently advertising
  // distorted dimensions to next/image.
  if (scenario.captureTarget === 'locator' && !known) {
    throw new Error(
      `Missing PUBLIC_EXPORT_DIMENSIONS entry for locator capture: ${scenario.publicExportPath}`
    );
  }
  // Fallback to viewport×2 retina dimensions for full-viewport captures whose
  // actual size we haven't catalogued yet (mostly safe because full-viewport
  // captures are always 1440×900 or 390×844 at deviceScaleFactor 2).
  const viewport = SCREENSHOT_VIEWPORTS[scenario.viewport];
  return {
    publicUrl: getPublicExportUrl(scenario),
    width: known?.width ?? viewport.width * 2,
    height: known?.height ?? viewport.height * 2,
    alt: scenario.title,
  };
}
