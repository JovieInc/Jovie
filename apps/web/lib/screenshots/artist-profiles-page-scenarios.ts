import { DESKTOP_PROFILE_READY_SELECTOR } from './profile-ready';
import type { ScreenshotScenario } from './types';

export interface ScreenshotScenarioInput
  extends Omit<
    ScreenshotScenario,
    'fullPage' | 'groupLabel' | 'theme' | 'viewport'
  > {
  readonly fullPage?: boolean;
  readonly theme?: ScreenshotScenario['theme'];
  readonly viewport?: ScreenshotScenario['viewport'];
}

export type ScreenshotScenarioSeed = Omit<
  ScreenshotScenarioInput,
  'consumers' | 'group'
>;

const IVO_PROFILE_ROUTE = '/demo/showcase/tim-white-profile?archetype=ivo';
const HANDLE_STEP_SELECTOR =
  '[data-testid="onboarding-stage-framed"]:has(form) div:has(> form)';

// The suggested handles under the field are not reserved names: stop above them.
const HANDLE_FIELD_SELECTOR =
  '[data-testid="onboarding-stage-framed"]:has(form) form fieldset > :first-child';

/**
 * Every picture on /artist-profiles (JOV-17949): the shared demo artist
 * (lib/demo-artist.ts) on the real public profile and the real setup step.
 */
export const ARTIST_PROFILES_PAGE_SCENARIOS: readonly ScreenshotScenarioSeed[] =
  [
    ...(
      [
        ['release', 'Song Out Now', 'release=live'],
        ['upcoming', 'Before Release Day', 'release=presave'],
        ['shows', 'On Tour', 'mode=tour'],
        ['music', 'Music', 'mode=listen'],
      ] as const
    ).map(([slug, title, query]) => ({
      id: `demo-artist-profile-${slug}-mobile`,
      title: `Demo Artist Profile — ${title}`,
      route: `${IVO_PROFILE_ROUTE}&${query}`,
      waitFor: '[data-testid="profile-compact-shell"]',
      viewport: 'mobile' as const,
      reducedMotion: true,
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

export const ARTIST_PROFILES_PAGE_EXPORT_DIMENSIONS = {
  'demo-artist-handle-desktop.png': { width: 1344, height: 338 },
  'demo-artist-handle-phone.png': { width: 632, height: 312 },
  'demo-artist-profile-desktop.png': { width: 2388, height: 888 },
  'demo-artist-profile-music-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-release-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-shows-phone.png': { width: 780, height: 1688 },
  'demo-artist-profile-signup.png': { width: 716, height: 788 },
  'demo-artist-profile-upcoming-phone.png': { width: 780, height: 1688 },
} as const;

/** End these locator captures at the bottom edge of the named element. */
export const CAPTURE_UNTIL_SELECTORS: Readonly<Record<string, string>> = {
  'demo-artist-handle-desktop': HANDLE_FIELD_SELECTOR,
  'demo-artist-handle-mobile': HANDLE_FIELD_SELECTOR,
};

/** A sheet opened by URL starts with a keyboard focus ring; a tap does not. */
export const CLEAR_FOCUS_SCENARIO_IDS: readonly string[] = [
  'tim-white-profile-pay-mobile',
];
