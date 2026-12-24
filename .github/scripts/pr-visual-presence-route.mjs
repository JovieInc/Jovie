/**
 * Presence capture (JOV-7140): the signed-in Presence route reads a database
 * the secretless capture runs without, so its files render the actual
 * workspace through the presence-connections fixture instead of the public
 * profile they used to fall back to.
 */
export const PRESENCE_CONNECTIONS_CAPTURE_ROUTE =
  '/renders/surfaces/presence-connections';
const PROFILE_PAY_CAPTURE_ROUTE =
  '/iframe.html?id=profile-payview--card-checkout-available&viewMode=story';
const PROFILE_PAY_CAPTURE_FILES = new Set([
  'apps/web/app/api/tips/create-checkout/route.ts',
  'apps/web/components/features/profile/views/PayView.tsx',
  'apps/web/components/features/profile/views/PayView.stories.tsx',
]);

const PROFILE_RAIL_LINKS_CAPTURE_ROUTE =
  '/iframe.html?id=features-dashboard-profilecontactsidebar-profileraildetails--links-only&viewMode=story';
const PROFILE_RAIL_LINKS_STORY =
  'apps/web/components/features/dashboard/organisms/profile-contact-sidebar/ProfileRailDetails.stories.tsx';

export const PRESENCE_SURFACE_FILE =
  /^apps\/web\/(?:app\/app\/\(shell\)\/(?:profiles|presence)\/|components\/features\/presence\/(?:PresencePhotoSyncRail(?:\.stories)?\.tsx|presence-workspace\.module\.css)$|lib\/profile-surfaces\/|lib\/presence-loop\/|lib\/screen-cert\/PresenceProfilesRenderFixture\.tsx$)/;

/**
 * The signed-in Presence pages read a database this capture does not have.
 * The import graph still names them; photograph the fixture instead.
 *
 * The graph also names admin pages by their folder, `/app/admin/*`. The app
 * serves those at `/app/ov/*` and redirects the folder path there
 * (next.config.js), and a capture that redirects fails.
 */
const UNCAPTURABLE_PRESENCE_ROUTES = new Set([
  '/app/presence',
  '/app/dashboard/presence',
  '/app/admin/presence',
]);

export function capturableSignedInRoute(url) {
  if (UNCAPTURABLE_PRESENCE_ROUTES.has(url)) {
    return PRESENCE_CONNECTIONS_CAPTURE_ROUTE;
  }
  return url ? url.replace(/^\/app\/admin(?=\/|$)/, '/app/ov') : url;
}

const PUBLIC_PROFILE_LINK_DEPENDENCIES = new Set([
  'apps/web/app/api/dashboard/social-links/route.shared.ts',
  'apps/web/lib/ingestion/avatar/candidate-extractor.ts',
  'apps/web/lib/utils/context-aware-links.ts',
  'apps/web/lib/utils/public-url.ts',
]);

const SHARED_PROFILE_LINK_DEPENDENCIES = new Set([
  'apps/web/lib/utils/platform-detection/detector.ts',
  'apps/web/lib/utils/platform-detection/registry.ts',
  'apps/web/lib/utils/platform-detection/subs.ts',
  'apps/web/lib/utils/platform-detection/validator.ts',
]);

/** Capture both consumers of shared URL detection and the public result of saved links. */
export function profileLinkRoutes(file, publicProfileRoute) {
  if (PROFILE_PAY_CAPTURE_FILES.has(file)) {
    return [publicProfileRoute, PROFILE_PAY_CAPTURE_ROUTE];
  }
  if (
    file === PROFILE_RAIL_LINKS_STORY ||
    file === 'apps/web/lib/utils/social-platform.ts'
  ) {
    return [PROFILE_RAIL_LINKS_CAPTURE_ROUTE];
  }
  if (file === 'apps/web/lib/profile-surfaces/presence-labels.ts') {
    return [
      publicProfileRoute,
      PRESENCE_CONNECTIONS_CAPTURE_ROUTE,
      PROFILE_RAIL_LINKS_CAPTURE_ROUTE,
    ];
  }
  if (SHARED_PROFILE_LINK_DEPENDENCIES.has(file)) {
    return [publicProfileRoute, PRESENCE_CONNECTIONS_CAPTURE_ROUTE];
  }
  if (PUBLIC_PROFILE_LINK_DEPENDENCIES.has(file)) return [publicProfileRoute];
  return PRESENCE_SURFACE_FILE.test(file)
    ? [PRESENCE_CONNECTIONS_CAPTURE_ROUTE]
    : null;
}

/** The capture route for a file the profile matcher selected. */
export function profileCaptureRoute(file, publicProfileRoute) {
  return PRESENCE_SURFACE_FILE.test(file)
    ? PRESENCE_CONNECTIONS_CAPTURE_ROUTE
    : publicProfileRoute;
}
