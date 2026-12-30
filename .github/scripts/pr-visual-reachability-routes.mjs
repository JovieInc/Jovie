/**
 * Photograph a changed file on a screen that actually imports it.
 *
 * Hand-written capture rules still win. This is the fallback before the
 * homepage default and before `unsupported-surface`: a static page, then a
 * story, then a layout's static child. The reverse index is built once from
 * the script location. The coverage check calls the router once per file and
 * does not pass `root`.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  PRODUCT_SCREENSHOT_CAPTURE_PAGE_PATHS,
  PRODUCTION_BLOCKED_PAGE_EXACT,
  PRODUCTION_BLOCKED_PAGE_PREFIXES,
} from '../../apps/web/lib/security/production-blocked-routes.ts';
import { createImportClosureReader } from '../../scripts/lib/component-import-closure.mjs';
import { renderingRoots } from '../../scripts/lib/rendering-reachability.mjs';
import { buildAppRouteIndex } from './pr-visual-capture-first-party-status.mjs';
import {
  colocatedStoryRoute,
  statesStoryRoute,
} from './pr-visual-colocated-story.mjs';
import { CODE_FLAGS_PATH } from './pr-visual-off-flag-capture.mjs';
import { capturableSignedInRoute } from './pr-visual-presence-route.mjs';
import { readMovedPages, servedAddress } from './pr-visual-served-address.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const HOME_PAGE = 'apps/web/app/(home)/page.tsx';
/** One screen, not every importer: a shared module must not multiply captures. */
const MAX_SCREENS = 1;
const SCREEN =
  /(?:\/(?:page|layout|template|error|global-error|not-found|loading|default)|\.stories)\.tsx$/u;
const CONVENTION =
  /\/(?:template|error|global-error|not-found|loading|default)\.tsx$/u;
const RENDERABLE = /\.(?:tsx|jsx)$/u;
const NON_SCREEN_ROOT =
  /(?:^|\/)(?:route|opengraph-image|twitter-image|icon|apple-icon|manifest|sitemap|robots)\.(?:tsx?|jsx?|mjs|json)$/u;
/** Intercepting routes are not route groups. Dropping them invents `/`. */
const INTERCEPT = /\/\(\.+/u;
/** The capture has no database, so the Ovie privacy lock covers these pages. */
const ADMIN_PAGE = /^\/app\/ov(?:[/?]|$)/u;

/** @type {Map<string, ReturnType<typeof buildIndex>>} */
const indexes = new Map();

/** The capture build is a production build: development-only pages 404 there. */
function productionBlocked(url) {
  if (PRODUCT_SCREENSHOT_CAPTURE_PAGE_PATHS.includes(url)) return false;
  return (
    PRODUCTION_BLOCKED_PAGE_EXACT.includes(url) ||
    PRODUCTION_BLOCKED_PAGE_PREFIXES.some(prefix => url.startsWith(prefix))
  );
}

function staticPageUrl(file, serves, moved) {
  if (INTERCEPT.test(file) || file.includes('[')) return null;
  const rel = file
    .replace(/^apps\/web\/app\//u, '')
    .replace(
      /\/(?:page|layout|template|error|global-error|not-found|loading|default)\.tsx$/u,
      ''
    );
  const parts = rel.split('/').filter(Boolean);
  if (parts.some(segment => segment.includes('['))) return null;
  const kept = parts.filter(
    segment =>
      !(segment.startsWith('(') && segment.endsWith(')')) &&
      !segment.startsWith('@')
  );
  const url = `/${kept.join('/')}`.replace(/\/$/u, '') || '/';
  if (!serves(url) || productionBlocked(url)) return null;
  return servedAddress(url, moved);
}

function rememberShortest(map, file, url) {
  const list = map.get(file) ?? [];
  if (!list.includes(url)) list.push(url);
  list.sort((a, b) => a.length - b.length || a.localeCompare(b));
  if (list.length > 8) list.length = 8;
  map.set(file, list);
}

function buildIndex(root) {
  const serves = buildAppRouteIndex(root);
  const moved = readMovedPages(root);
  const read = createImportClosureReader(root);
  const roots = renderingRoots(root);
  const homeFiles = new Set(read([HOME_PAGE]).files);
  const staticPages = [];
  const stories = [];
  const layouts = [];
  for (const file of roots) {
    if (file.endsWith('.stories.tsx')) stories.push(file);
    else if (/\/page\.tsx$/u.test(file)) {
      const url = staticPageUrl(file, serves, moved);
      if (url) staticPages.push({ file, url });
    } else if (/\/layout\.tsx$/u.test(file)) layouts.push(file);
  }

  const known = new Set(read(roots).files);
  const screenFiles = new Set(
    read(roots.filter(file => SCREEN.test(file))).files
  );
  const staticReach = new Map();
  const storyReach = new Map();
  const layoutReach = new Map();

  for (const { file, url } of staticPages)
    for (const reached of read([file]).files)
      rememberShortest(staticReach, reached, url);

  for (const story of stories) {
    const url = colocatedStoryRoute(story, root);
    if (!url) continue;
    for (const reached of read([story]).files)
      if (!storyReach.has(reached)) storyReach.set(reached, url);
  }

  for (const layout of layouts)
    for (const reached of read([layout]).files) {
      const list = layoutReach.get(reached) ?? [];
      list.push(layout);
      layoutReach.set(reached, list);
    }

  const layoutChildren = new Map();
  for (const layout of layouts) {
    const dir = layout.slice(0, layout.lastIndexOf('/') + 1);
    const urls = [
      ...new Set(
        staticPages
          .filter(page => page.file.startsWith(dir))
          .map(page => page.url)
      ),
    ].sort((a, b) => a.length - b.length || a.localeCompare(b));
    layoutChildren.set(layout, urls);
  }

  return {
    root,
    serves,
    moved,
    homeFiles,
    known,
    screenFiles,
    staticReach,
    storyReach,
    layoutReach,
    layoutChildren,
  };
}

function indexFor(root) {
  const cached = indexes.get(root);
  if (cached) return cached;
  const built = buildIndex(root);
  indexes.set(root, built);
  return built;
}

function allowed(urls, file, homeFiles) {
  return (urls ?? []).filter(url => url !== '/' || homeFiles.has(file));
}

function pageRoute(placement) {
  const routes = placement && 'routes' in placement ? placement.routes : [];
  return routes.find(url => !url.includes('viewMode=story')) ?? null;
}

/**
 * The painted-screen checks themselves. Without a screen of their own the lane
 * read a change to them as "no UI change" and passed without running them.
 */
const SCREEN_CHECK_FILE =
  /^apps\/web\/tests\/(?:e2e\/utils|product-screenshots(?:\/fixtures)?)\/(?:route-dom-|shell-material-)/;

/**
 * Place `file` from the import graph. A states story still wins over a page.
 * A regular story does not: a page that draws the file, including `/` when
 * the homepage closure contains it, is the photograph. The flag ledger is
 * left for the off-flag rule. Returns false when this checkout has no opinion.
 *
 * @param {string} file
 * @param {Set<string>} routes
 * @param {{ file: string, reason: string }[]} missingCoverage
 * @returns {boolean}
 */
export function applyCapturePlacement(file, routes, missingCoverage) {
  if (file === CODE_FLAGS_PATH) return false;
  if (SCREEN_CHECK_FILE.test(file)) {
    routes.add('/');
    return true;
  }
  const statesStory = statesStoryRoute(file);
  if (statesStory) {
    routes.add(statesStory);
    return true;
  }
  const placement = captureRoutesForFile(file);
  const page = capturableSignedInRoute(pageRoute(placement));
  if (page) {
    routes.add(page);
    return true;
  }
  const ownStory = colocatedStoryRoute(file);
  if (ownStory) {
    routes.add(ownStory);
    return true;
  }
  if (!placement) return false;
  if ('routes' in placement && placement.routes.length) {
    for (const route of placement.routes) routes.add(route);
    return true;
  }
  if ('gap' in placement)
    missingCoverage.push({ file, reason: 'unsupported-surface' });
  return true;
}

/** True when the graph can photograph `file` on a servable screen. */
export function hasCaptureRoute(file) {
  if (SCREEN_CHECK_FILE.test(file)) return true;
  const placement = captureRoutesForFile(file);
  return Boolean(placement && 'routes' in placement && placement.routes.length);
}

/**
 * Where to photograph `file`, or null when this checkout has no opinion
 * (a synthetic path the tests invent). `routes` is at most one screen.
 * `gap` is a renderable file no servable screen reaches. `skip` is a
 * non-screen file: do not mark it `unsupported-surface` and do not invent a URL.
 *
 * @param {string} file
 * @param {string} [root]
 * @returns {{ routes: string[] } | { gap: true } | { skip: true } | null}
 */
export function captureRoutesForFile(file, root = REPO_ROOT) {
  if (!file || !existsSync(path.join(root, file))) return null;
  const index = indexFor(root);
  if (!index.known.has(file)) return null;

  const pages = allowed(index.staticReach.get(file), file, index.homeFiles);
  const open = pages.filter(url => !ADMIN_PAGE.test(url));
  if (open.length) return { routes: open.slice(0, MAX_SCREENS) };

  const story = index.storyReach.get(file);
  if (story) return { routes: [story] };

  const layouts = [...(index.layoutReach.get(file) ?? [])].sort(
    (a, b) => b.length - a.length
  );
  for (const layout of layouts) {
    const children = allowed(
      index.layoutChildren.get(layout),
      file,
      index.homeFiles
    );
    if (children.length) return { routes: children.slice(0, MAX_SCREENS) };
  }
  if (pages.length) return { routes: pages.slice(0, MAX_SCREENS) };

  if (CONVENTION.test(file)) {
    const url = staticPageUrl(file, index.serves, index.moved);
    if (url && (url !== '/' || index.homeFiles.has(file)))
      return { routes: [url] };
  }

  if (RENDERABLE.test(file) && !NON_SCREEN_ROOT.test(file))
    return { gap: true };
  if (index.screenFiles.has(file)) return { gap: true };
  return { skip: true };
}
