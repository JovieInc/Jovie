import { APP_ROUTES } from '@/constants/routes';

export type DashboardSegmentSkeletonVariant =
  | 'default'
  | 'admin'
  | 'insights'
  | 'profile'
  | 'tour';

function normalizeAppShellPath(pathname: string): string {
  const normalizedSegments = pathname
    .split('/')
    .filter(segment => segment.length > 0 && !/^\([^/]+\)$/.test(segment));

  if (normalizedSegments.length === 0) {
    return '/';
  }

  return `/${normalizedSegments.join('/')}`;
}

function parseAppShellPath(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }

  try {
    return normalizeAppShellPath(
      new URL(headerValue, 'https://jovie.local').pathname
    );
  } catch {
    return null;
  }
}

function matchesExactRoute(
  pathname: string | null,
  ...routes: readonly string[]
): boolean {
  if (!pathname) return false;
  return routes.includes(pathname);
}

function matchesRoutePrefix(
  pathname: string | null,
  ...routes: readonly string[]
): boolean {
  if (!pathname) return false;
  return routes.some(
    route => pathname === route || pathname.startsWith(`${route}/`)
  );
}

function matchesNestedRoute(
  pathname: string | null,
  ...routes: readonly string[]
): boolean {
  if (!pathname) return false;
  return routes.some(route => pathname.startsWith(`${route}/`));
}

export function resolveAppShellRequestPath(
  ...headerValues: readonly (string | null)[]
): string | null {
  return resolveAppShellLoadingPath(...headerValues) ?? APP_ROUTES.DASHBOARD;
}

/**
 * Resolves only paths explicitly supplied by Next's request headers.
 *
 * Loading boundaries must not borrow the `/app` fallback used by the
 * authenticated dashboard flow: `/app` is a chat route and would flash a
 * composer while the actual destination is still unknown.
 */
export function resolveAppShellLoadingPath(
  ...headerValues: readonly (string | null)[]
): string | null {
  for (const headerValue of headerValues) {
    const pathname = parseAppShellPath(headerValue);
    if (pathname) {
      return pathname;
    }
  }

  return null;
}

/** Home (`/app`) renders the Opportunity Inbox. */
export function isInboxShellRoute(pathname: string | null): boolean {
  return matchesExactRoute(pathname, APP_ROUTES.DASHBOARD);
}

export function isChatShellRoute(pathname: string | null): boolean {
  return (
    matchesExactRoute(pathname, APP_ROUTES.DASHBOARD) ||
    matchesRoutePrefix(pathname, APP_ROUTES.CHAT) ||
    matchesRoutePrefix(pathname, APP_ROUTES.CHATS) ||
    matchesRoutePrefix(pathname, APP_ROUTES.THREADS)
  );
}

export function isThreadsShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(pathname, APP_ROUTES.CHATS, APP_ROUTES.THREADS);
}

export function isReleasesShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.RELEASES,
    APP_ROUTES.DASHBOARD_RELEASES
  );
}

export function isLyricsShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(pathname, APP_ROUTES.LYRICS);
}

export function isLibraryShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.LIBRARY,
    APP_ROUTES.DASHBOARD_LIBRARY,
    APP_ROUTES.LEGACY_DASHBOARD_LIBRARY
  );
}

export function isLinksShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.LINKS,
    APP_ROUTES.DASHBOARD_LINKS
  );
}

export function isTasksShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.TASKS,
    APP_ROUTES.DASHBOARD_TASKS
  );
}

export function isInsightsShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.INSIGHTS,
    `${APP_ROUTES.LEGACY_DASHBOARD}/insights`
  );
}

export function isHudShellRoute(pathname: string | null): boolean {
  return matchesExactRoute(pathname, APP_ROUTES.HUD);
}

export function isAdminShellRoute(pathname: string | null): boolean {
  return (
    matchesRoutePrefix(pathname, APP_ROUTES.ADMIN) || isHudShellRoute(pathname)
  );
}

export function isPresenceShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.PRESENCE,
    APP_ROUTES.PROFILES,
    `${APP_ROUTES.LEGACY_DASHBOARD}/presence`
  );
}

export function isSetupShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(pathname, APP_ROUTES.SETUP);
}

export function isTouringShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.TOUR_DATES,
    APP_ROUTES.DASHBOARD_TOUR_DATES
  );
}

export function resolveDashboardSegmentSkeletonVariant(
  pathname: string | null
): DashboardSegmentSkeletonVariant {
  if (isAdminShellRoute(pathname)) return 'admin';
  if (isInsightsShellRoute(pathname)) return 'insights';
  if (isPresenceShellRoute(pathname)) return 'profile';
  if (isTouringShellRoute(pathname)) return 'tour';
  return 'default';
}

export function isAudienceShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.AUDIENCE,
    APP_ROUTES.DASHBOARD_AUDIENCE
  );
}

export function isCalendarShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(pathname, APP_ROUTES.CALENDAR);
}

export function isOvShellRoute(pathname: string | null): boolean {
  return (
    matchesRoutePrefix(pathname, APP_ROUTES.OV) || isHudShellRoute(pathname)
  );
}

function isDashboardSubRoute(pathname: string | null): boolean {
  return matchesNestedRoute(pathname, APP_ROUTES.LEGACY_DASHBOARD);
}

export function isSettingsShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(pathname, APP_ROUTES.SETTINGS);
}

/** Earnings has no page of its own: it redirects into profile settings. */
export function isEarningsShellRoute(pathname: string | null): boolean {
  return matchesRoutePrefix(
    pathname,
    APP_ROUTES.EARNINGS,
    APP_ROUTES.DASHBOARD_EARNINGS
  );
}

function isLightweightShellRoute(pathname: string | null): boolean {
  return (
    isChatShellRoute(pathname) ||
    isThreadsShellRoute(pathname) ||
    isReleasesShellRoute(pathname) ||
    isLyricsShellRoute(pathname) ||
    isLibraryShellRoute(pathname) ||
    isLinksShellRoute(pathname) ||
    isTasksShellRoute(pathname) ||
    isInsightsShellRoute(pathname) ||
    isPresenceShellRoute(pathname) ||
    isAudienceShellRoute(pathname) ||
    isCalendarShellRoute(pathname) ||
    isOvShellRoute(pathname) ||
    isSetupShellRoute(pathname) ||
    isDashboardSubRoute(pathname) ||
    isSettingsShellRoute(pathname)
  );
}

export function shouldUseEssentialShellData(pathname: string | null): boolean {
  return isLightweightShellRoute(pathname);
}

/**
 * Profile settings is an essential-shell route, so the shared shell would
 * otherwise leave the companion rail closed. Account → Back changes the rail
 * scope and the closed reset wins unless this surface defaults open again.
 * Chat stays closed (JOV-7150).
 */
export function shouldDefaultOpenShellPreview(
  pathname: string | null,
  useEssentialShell: boolean
): boolean {
  if (!useEssentialShell) return true;
  if (!pathname) return false;
  return (
    pathname === APP_ROUTES.SETTINGS_PROFILE ||
    pathname.startsWith(`${APP_ROUTES.SETTINGS_PROFILE}/`)
  );
}

export function shouldRedirectToOnboarding(pathname: string | null): boolean {
  return (
    isChatShellRoute(pathname) ||
    isThreadsShellRoute(pathname) ||
    isReleasesShellRoute(pathname) ||
    isLyricsShellRoute(pathname) ||
    isLibraryShellRoute(pathname) ||
    isLinksShellRoute(pathname) ||
    isTasksShellRoute(pathname) ||
    isInsightsShellRoute(pathname) ||
    isPresenceShellRoute(pathname) ||
    isAudienceShellRoute(pathname) ||
    isCalendarShellRoute(pathname) ||
    isDashboardSubRoute(pathname)
  );
}
