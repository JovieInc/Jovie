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

/** Presence workspace files capture through the connections fixture. */
export function presenceCaptureRoutes(file) {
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
