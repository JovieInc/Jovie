import { existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const BLOG_ARTICLE_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/blog/[slug]/loading.tsx',
  'apps/web/app/(marketing)/blog/components/BlogArticleFrame.tsx',
  'apps/web/components/organisms/BlogPostPage.tsx',
]);
const BOOK_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
export const PAY_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:components\/features\/pay\/PayLanding\.tsx|app\/\(marketing\)\/pay\/)/;
const COMMAND_PALETTE_LANDING_CAPTURE_FILE =
  /^apps\/web\/(?:lib\/marketing\/CommandPaletteSurface\.tsx|app\/\(marketing\)\/product\/command-palette\/(?:CommandPaletteLanding|page)\.tsx)$/;

const MARKETING_ROUTE_ROOT = 'apps/web/app/(marketing)';
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DYNAMIC_SEGMENT = /\[[^/[\]]+\]/;

/**
 * Every dynamic marketing segment is bound to the route manifest's health-check
 * path (`apps/web/data/marketing/routeManifest.ts`), which is a page the app
 * asserts it really serves. A segment with no seed fails closed: the capture
 * lane cannot open it, so it must not claim that it did.
 */
const DYNAMIC_ROUTE_SEEDS = new Map([
  ['/alternatives/[slug]', '/alternatives/linktree'],
  ['/blog/[slug]', BLOG_ARTICLE_CAPTURE_ROUTE],
  ['/blog/category/[slug]', '/blog/category/artist-management'],
  ['/blog/authors/[username]', '/blog/authors/tim'],
  ['/changelog/[version]', '/changelog/26.8.1'],
  ['/compare/[slug]', '/compare/linktree'],
  ['/renders/[state]', '/renders/catalog'],
  ['/solutions/[audience]', '/solutions/artists'],
]);

/**
 * Redirect-only marketing routes serve another route's page, so that page is the
 * honest capture. `/new` and `/voice` send visitors home; the demo video pair
 * redirects to `/product` while `SHOW_PRODUCT_DEMO_VIDEO` is off
 * (`apps/web/lib/flags/marketing-static.ts`).
 */
const REDIRECT_CAPTURE_ROUTES = new Map([
  ['/artist-profile', '/artist-profiles'],
  ['/new', '/'],
  ['/voice', '/'],
  ['/demo/video', '/product'],
  ['/demovideo', '/product'],
]);

/**
 * The route manifest binds these to `expected: 'not-found'` — production
 * blocked noindex paths with no published record behind them. A capture cannot
 * open them, so a change under them is unavailable evidence, not a homepage
 * screenshot.
 */
const NOT_FOUND_ROUTE_PATTERNS = new Set([
  '/engineering/[slug]',
  '/engineering/preview',
  '/engineering/preview/[slug]',
]);

const routeDirCache = new Map();

function isMarketingRouteDir(dir, root) {
  const key = `${root}\u0000${dir}`;
  const cached = routeDirCache.get(key);
  if (cached !== undefined) return cached;
  const isRoute = existsSync(join(root, dir, 'page.tsx'));
  routeDirCache.set(key, isRoute);
  return isRoute;
}

/** The `(marketing)`-relative directory that owns `file`, or null when none does. */
function owningMarketingRouteDir(file, root) {
  const dir = posix.dirname(file);
  if (!dir.startsWith(`${MARKETING_ROUTE_ROOT}/`)) return null;
  let relative = dir.slice(MARKETING_ROUTE_ROOT.length + 1);
  while (true) {
    if (isMarketingRouteDir(`${MARKETING_ROUTE_ROOT}/${relative}`, root))
      return relative;
    if (!relative) return null;
    const parent = posix.dirname(relative);
    relative = parent === '.' ? '' : parent;
  }
}

/** The served path pattern for a marketing file, or null for shared chrome. */
export function marketingRoutePattern(file, { root = REPO_ROOT } = {}) {
  const owned = owningMarketingRouteDir(file, root);
  if (!owned) return null;
  return `/${owned}`;
}

/**
 * The capture target for one serving pattern: its own route, its seeded
 * representative, the route a redirect serves, or a fail-closed refusal.
 */
export function resolveMarketingRoutePattern(pattern) {
  if (pattern === '/') return null;
  if (NOT_FOUND_ROUTE_PATTERNS.has(pattern))
    return { unsupported: 'not-found-per-route-manifest' };
  if (!DYNAMIC_SEGMENT.test(pattern)) {
    return { route: REDIRECT_CAPTURE_ROUTES.get(pattern) ?? pattern };
  }
  const seed = DYNAMIC_ROUTE_SEEDS.get(pattern);
  return seed ? { route: seed } : { unsupported: 'no-capture-seed' };
}

export function marketingLandingCaptureRoute(file) {
  if (BLOG_ARTICLE_CAPTURE_FILES.has(file)) return BLOG_ARTICLE_CAPTURE_ROUTE;
  if (BOOK_LANDING_CAPTURE_FILE.test(file)) return '/demo/book-landing';
  if (file === 'apps/web/app/(marketing)/support/SupportContent.tsx')
    return '/support';
  if (
    file === 'apps/web/app/(marketing)/about/page.tsx' ||
    file === 'apps/web/components/organisms/AboutPageContent.stories.tsx'
  )
    return '/about';
  if (PAY_LANDING_CAPTURE_FILE.test(file)) return '/pay';
  if (COMMAND_PALETTE_LANDING_CAPTURE_FILE.test(file))
    return '/product/command-palette';
  return null;
}

/**
 * Resolves a marketing subject to the route that actually serves it:
 * `{ route }` to capture it, `{ unsupported }` when no capture can open it, or
 * null when the file is shared marketing chrome rather than an addressable route.
 */
export function marketingSubjectCapture(file, { root = REPO_ROOT } = {}) {
  const allowlisted = marketingLandingCaptureRoute(file);
  if (allowlisted) return { route: allowlisted };
  const pattern = marketingRoutePattern(file, { root });
  if (!pattern) return null;
  return resolveMarketingRoutePattern(pattern);
}

import { BLOG_ARTICLE_CAPTURE_ROUTE } from './pr-visual-blog-article-capture.mjs';
