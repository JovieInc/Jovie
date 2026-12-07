/**
 * Presence capture (JOV-7140): the signed-in Presence route reads a database
 * the secretless capture runs without, so its files render the actual
 * workspace through the presence-connections fixture instead of the public
 * profile they used to fall back to.
 */
export const PRESENCE_CONNECTIONS_CAPTURE_ROUTE =
  '/renders/surfaces/presence-connections';

export const PRESENCE_SURFACE_FILE =
  /^apps\/web\/(?:app\/app\/\(shell\)\/(?:profiles|presence)\/|components\/features\/presence\/(?:PresencePhotoSyncRail(?:\.stories)?\.tsx|presence-workspace\.module\.css)$|lib\/profile-surfaces\/|lib\/screen-cert\/PresenceProfilesRenderFixture\.tsx$)/;

const PUBLIC_PROFILE_LINK_DEPENDENCIES = new Set([
  'apps/web/app/api/dashboard/social-links/route.shared.ts',
  'apps/web/lib/ingestion/avatar/candidate-extractor.ts',
  'apps/web/lib/utils/context-aware-links.ts',
]);

const SHARED_PROFILE_LINK_DEPENDENCIES = new Set([
  'apps/web/lib/utils/platform-detection/detector.ts',
  'apps/web/lib/utils/platform-detection/registry.ts',
  'apps/web/lib/utils/platform-detection/subs.ts',
  'apps/web/lib/utils/platform-detection/validator.ts',
]);

/** Capture both consumers of shared URL detection and the public result of saved links. */
export function profileLinkRoutes(file, publicProfileRoute) {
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
