// Root chrome: the root layout and the server helper that decides which
// global chrome it paints (cookie banner, demo-recording mode). Both wrap every
// public and app surface, so capture the public home and the authenticated
// shell. The claim page reads the same helper for its own cookie banner.
// Literal routes: the router imports this module, so importing its route
// constants back would be circular. They equal PUBLIC_HOME_CAPTURE_ROUTE and
// AUTHENTICATED_CHAT_CAPTURE_ROUTE (asserted in the routing test).
export const CLAIM_CAPTURE_ROUTE = '/claim';

const ROOT_CHROME = ['/', '/app/chat'];
const PROFILE_PERSONALIZATION = '/profile-personalization';

const ROOT_CHROME_ROUTES_BY_FILE = new Map([
  ['apps/web/app/layout.tsx', ROOT_CHROME],
  ['apps/web/lib/demo-recording.ts', [...ROOT_CHROME, CLAIM_CAPTURE_ROUTE]],
  ['apps/web/app/claim/page.tsx', [CLAIM_CAPTURE_ROUTE]],
  // The brief moved from /ai. Capture the destination when either source path
  // changes, and cover the public header/footer affected by site chrome.
  ['apps/web/app/(marketing)/ai/page.tsx', [PROFILE_PERSONALIZATION]],
  [
    'apps/web/app/(marketing)/profile-personalization/page.tsx',
    [PROFILE_PERSONALIZATION],
  ],
  [
    'apps/web/lib/content-records/site-chrome.ts',
    ['/', PROFILE_PERSONALIZATION],
  ],
  ['apps/web/lib/seo/page-certification.ts', [PROFILE_PERSONALIZATION]],
]);

/** Adds the root-chrome capture routes for `file`; true when it owns the file. */
export function routeRootChromeSurface(file, routes) {
  const owned = ROOT_CHROME_ROUTES_BY_FILE.get(file);
  for (const route of owned ?? []) routes.add(route);
  return Boolean(owned);
}
