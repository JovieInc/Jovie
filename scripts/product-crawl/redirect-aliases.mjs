// Where a signed-in load of an /app route is allowed to land (COV-02, the
// 2026-11-28 production audit). The crawl used to count any redirect as a
// pass, so 54 admin pages that bounce the non-admin test identity to /app read
// as 54 rendered admin pages. Now every load records its final URL, and a
// signed-in /app or /hud load counts as covered only when it stayed on the
// requested path, or when the route is a reviewed alias below and it landed on
// that alias's target. Anything else is not covered.
//
// Reviewed list, one entry per redirect stub: the page files under
// apps/web/app/app/ whose only job is redirect(), and the /app sources of
// next.config.js redirects() (those run first). sample-params.test.mjs pins
// every entry to the redirect its source still makes, and fails when a stub
// or a next.config redirect has no entry. Targets are the pathnames the server
// sends (queries dropped); a conditional stub lists each target it can send.
// Pure: no I/O.

// admin/layout.tsx sends anyone without the admin role to APP_ROUTES.DASHBOARD.
export const ADMIN_BOUNCE = '/app';

export const REDIRECT_ALIASES = Object.freeze({
  // next.config.js redirects() (run before the page files)
  '/app/dashboard': '/app',
  '/app/releases': '/app/library',
  '/app/dashboard/chat': '/app/chat',
  '/app/settings': '/app/settings/account',
  '/app/settings/artist-profile': '/app/settings/profile',
  '/app/settings/delete-account': '/app/settings/data-privacy',
  '/app/settings/notifications': '/app/settings/account',
  '/app/admin/waitlist': '/app/ov/people',
  '/app/admin/creators': '/app/ov/people',
  '/app/admin/users': '/app/ov/people',
  '/app/admin/feedback': '/app/ov/people',
  '/app/admin/leads': '/app/ov/growth',
  '/app/admin/outreach': '/app/ov/growth',
  '/app/admin/campaigns': '/app/ov/growth',
  '/app/admin/ingest': '/app/ov/growth',
  // Page files that only redirect (apps/web/app/app/(shell)/<route>/page.tsx)
  '/app/admin/algorithm-health': '/app/ov/people',
  '/app/admin/growth/yc-metrics': '/app/ov/ops',
  '/app/admin/hud': '/app/ov',
  '/app/admin/outreach/dm': '/app/ov/growth',
  '/app/admin/outreach/email': '/app/ov/growth',
  '/app/admin/outreach/review': '/app/ov/growth',
  '/app/admin/releases': '/app/ov/people',
  '/app/audience': '/app/contacts',
  '/app/contact': '/app/settings/contacts',
  '/app/dashboard/audience': '/app/audience',
  '/app/dashboard/catalog-scan': '/app/presence',
  '/app/dashboard/contacts': '/app/settings/contacts',
  '/app/dashboard/insights': '/app/insights',
  '/app/insights': '/app/contacts',
  '/app/dashboard/library': '/app/library',
  '/app/dashboard/links': '/app/links',
  '/app/dashboard/presence': '/app/presence',
  '/app/dashboard/profile': '/app/chat',
  '/app/dashboard/tasks': '/app/tasks',
  '/app/dashboard/tour-dates': '/app/tour-dates',
  '/app/feature-flags': '/app/ov/features',
  '/app/jovie-work': '/app',
  '/app/profile': '/app/chat',
  '/app/profiles': '/app/presence',
  // Non-admin: Settings > Profile; admin: Ops.
  '/app/settings/admin': ['/app/settings/profile', '/app/ov/ops'],
  // Renders itself when Stripe Connect is on; otherwise Billing.
  '/app/settings/payments': '/app/settings/billing',
  '/app/threads': '/app/chats',
  '/app/tipping': '/app/settings/profile',
  '/app/tracks': '/app/library',
});

// Page files that call redirect() only on an error path and otherwise render
// themselves, so they are screens, not aliases. Pinned by the same test.
export const CONDITIONAL_SCREENS = Object.freeze({
  // redirect(APP_ROUTES.SIGNIN) only when the session is gone
  '/app/money': 'apps/web/app/app/money/page.tsx',
  // redirect(APP_ROUTES.ADMIN_OPS) only for a kiosk request
  '/hud': 'apps/web/app/hud/page.tsx',
});

// Loads judged by final URL: the signed-in product. Public routes keep their
// old coverage rule until they have a reviewed alias list of their own
// (their final URL is still recorded on every row).
export const JUDGED_ROUTE = /^\/(app|hud)(\/|$)/;
const ADMIN_ROUTE = /^\/(app\/(admin|ov)|hud)(\/|$)/;

/** Pathname a URL lands on, as the crawl compares it: no query, no trailing
 * slash, and admin's /app/ov alias read as /app/admin (next.config.js
 * redirects /app/admin/* to /app/ov/* and rewrites it back).
 * @param {string | undefined | null} url */
export function landingPath(url) {
  if (!url) return null;
  let path;
  try {
    path = new URL(url, 'https://jov.ie').pathname;
  } catch {
    return null;
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path.replace(/^\/app\/ov(?=\/|$)/, '/app/admin');
}

/** What a load's receipt row records as where it ended: path and query on the
 * crawled host, the whole address anywhere else. */
export function finalUrlOf(href, host) {
  const landed = new URL(href);
  return landed.host === host
    ? `${landed.pathname}${landed.search}`
    : landed.href;
}

/** @param {string} route */
export const isAdminRoute = route => ADMIN_ROUTE.test(landingPath(route) ?? '');

/** Every path a load of the alias may end on, following alias chains.
 * @param {string} route */
export function aliasLandings(route) {
  const out = new Set();
  const queue = [route];
  const visited = new Set();
  while (queue.length) {
    const r = /** @type {string} */ (queue.shift());
    const key = landingPath(r);
    if (!key || visited.has(key)) continue;
    visited.add(key);
    const raw = Object.entries(REDIRECT_ALIASES).find(
      ([from]) => landingPath(from) === key
    )?.[1];
    if (!raw) {
      if (r !== route) out.add(key);
      continue;
    }
    for (const to of [raw].flat()) queue.push(to);
  }
  return out;
}

/** Whether the alias chain of a route passes through an admin page.
 * @param {string} route */
function aliasNeedsAdmin(route) {
  return [...aliasLandings(route)].some(p => ADMIN_ROUTE.test(p));
}

/**
 * How a load counts toward coverage.
 *  covered     rendered the requested path
 *  alias       a reviewed alias that landed on its declared target
 *  needs-admin an admin page that sent the test identity away (or 401/403)
 *  redirected  landed somewhere neither requested nor declared
 *  unknown     no final URL was recorded, so nothing proves what rendered
 * Rows outside JUDGED_ROUTE are 'covered' (the old rule). A stranger's /app
 * load normally stops at the sign-in wall, which the gate handles first.
 * @param {{ route: string, url?: string, finalUrl?: string, status?: number }} row
 */
export function loadCoverage(row) {
  if (!JUDGED_ROUTE.test(row.route)) return { kind: 'covered' };
  const landed = landingPath(row.finalUrl);
  if (!landed) return { kind: 'unknown' };
  const asked = landingPath(row.url ?? row.route);
  const admin = isAdminRoute(row.route) || aliasNeedsAdmin(row.route);
  if (admin && (landed === ADMIN_BOUNCE || [401, 403].includes(row.status)))
    return { kind: 'needs-admin', landed };
  if (landed === asked) return { kind: 'covered', landed };
  if (aliasLandings(row.route).has(landed)) return { kind: 'alias', landed };
  return { kind: 'redirected', landed };
}
