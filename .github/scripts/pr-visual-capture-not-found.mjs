// The 404 page has no fixture route: it is what an unknown path renders, with
// HTTP 404. The retired editor falls through to the streaming public
// not-found boundary, which can commit HTTP 200 before the miss resolves.
//
// A route door registered after the availability baseline froze renders that
// same boundary while the certification ledger leaves it hidden. Capture
// expects the miss until the door is certified and the route returns 200.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DOOR_REGISTRY_PATH = 'apps/web/data/availability/door-registry.json';
const AVAILABILITY_BASELINE_PATH =
  'apps/web/data/availability/availability-baseline.gen.json';

/** Static route paths whose registered door is still outside the frozen baseline. */
export function hiddenRegisteredDoorRoutes(root = REPO_ROOT) {
  const registryPath = resolve(root, DOOR_REGISTRY_PATH);
  const baselinePath = resolve(root, AVAILABILITY_BASELINE_PATH);
  // Partial checkouts (routing fixtures) omit availability data. Capture of a
  // real tree always has both files, so a missing file means no hidden door.
  if (!existsSync(registryPath) || !existsSync(baselinePath)) return new Set();
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const ledgerPath = resolve(
    root,
    'apps/web/data/availability/release-ledger.json'
  );
  const approvals = existsSync(ledgerPath)
    ? JSON.parse(readFileSync(ledgerPath, 'utf8'))
    : {};
  const routes = new Set();
  for (const door of Object.keys(registry.doors ?? {})) {
    if (!door.startsWith('route:') || baseline.doors?.[door]) continue;
    if (approvals[door] && approvals[door] === registry.doors[door].issue)
      continue;
    const path = door.slice('route:'.length);
    if (!path.includes('[')) routes.add(path);
  }
  return routes;
}

const HIDDEN_REGISTERED_DOOR_ROUTES = hiddenRegisteredDoorRoutes();

// demo/showcase/[surface] calls notFound() for an id outside
// DEMO_SHOWCASE_SURFACE_IDS, so this renders app/not-found.tsx.
export const NOT_FOUND_CAPTURE_ROUTE =
  '/demo/showcase/__visual-review-not-found';
// A 40-character handle, over USERNAME_MAX_LENGTH: [username]/page.tsx rejects
// it before any lookup and renders app/[username]/not-found.tsx.
export const PROFILE_NOT_FOUND_CAPTURE_ROUTE =
  '/visual-review-not-found-overlong-handle';

export const RETIRED_EDITOR_CAPTURE_ROUTE = '/exp/page-builder';

const BOTH = [NOT_FOUND_CAPTURE_ROUTE, PROFILE_NOT_FOUND_CAPTURE_ROUTE];
const NOT_FOUND_ROUTES_BY_FILE = new Map([
  ['apps/web/app/exp/page-builder/page.tsx', [RETIRED_EDITOR_CAPTURE_ROUTE]],
  [
    'apps/web/app/exp/page-builder/PageBuilderClient.tsx',
    [RETIRED_EDITOR_CAPTURE_ROUTE],
  ],
  [
    'apps/web/app/exp/page-builder/page-builder.css',
    [RETIRED_EDITOR_CAPTURE_ROUTE],
  ],
  ['apps/web/app/not-found.tsx', [NOT_FOUND_CAPTURE_ROUTE]],
  // Re-exports app/not-found.tsx, so the root capture renders it exactly.
  ['apps/web/app/[username]/[slug]/not-found.tsx', [NOT_FOUND_CAPTURE_ROUTE]],
  ['apps/web/app/[username]/not-found.tsx', [PROFILE_NOT_FOUND_CAPTURE_ROUTE]],
  // Shared by both boundaries.
  ['apps/web/components/site/NotFoundPageContent.tsx', BOTH],
  ['apps/web/lib/routing/not-found-copy.ts', BOTH],
  ['apps/web/lib/seo/not-found-metadata.ts', BOTH],
]);

/** Adds the not-found capture routes for `file`; true when it owns the file. */
export function routeNotFoundSurface(file, routes) {
  const owned = NOT_FOUND_ROUTES_BY_FILE.get(file);
  for (const route of owned ?? []) routes.add(route);
  return Boolean(owned);
}

export function isNotFoundCaptureRoute(route) {
  return (
    route === RETIRED_EDITOR_CAPTURE_ROUTE ||
    BOTH.includes(route) ||
    HIDDEN_REGISTERED_DOOR_ROUTES.has(route)
  );
}

/**
 * Throws unless the navigation answered the route's expected status: exactly
 * 404 on boundary fixtures (or 200 on the retired streaming route), and 2xx
 * on every other route. The painted boundary is verified separately.
 * @param {string} route
 * @param {{ ok(): boolean, status(): number } | null | undefined} response
 */
export function assertCaptureResponse(route, response) {
  const status = response?.status() ?? 'unknown';
  if (!isNotFoundCaptureRoute(route)) {
    if (!response?.ok()) throw new Error(`HTTP ${status}`);
  } else if (
    status !== 404 &&
    !(route === RETIRED_EDITOR_CAPTURE_ROUTE && status === 200)
  ) {
    throw new Error(`HTTP ${status}; expected HTTP 404`);
  }
}

/**
 * Chromium logs the 404 document itself as a failed resource. That one line
 * is the expected outcome on a not-found route; any other error still blocks.
 */
export function isExpectedNotFoundConsoleError(route, text, url, baseUrl) {
  if (!isNotFoundCaptureRoute(route)) return false;
  if (!/^Failed to load resource: [^.]* status of 404\b/.test(String(text)))
    return false;
  try {
    const actual = new URL(url);
    const expected = new URL(route, baseUrl);
    return (
      actual.origin === expected.origin && actual.pathname === expected.pathname
    );
  } catch {
    return false;
  }
}

/** The page drew the not-found boundary, not an empty or error shell. */
export async function assertNotFoundSurface(page, { timeout = 30_000 } = {}) {
  await page
    .getByTestId('not-found')
    .filter({ visible: true })
    .first()
    .waitFor({ state: 'visible', timeout });
}

/** Verify the painted surface after checking the HTTP status. */
export async function assertCaptureSurface(page, route, pageText) {
  if (isNotFoundCaptureRoute(route)) {
    if (
      route === RETIRED_EDITOR_CAPTURE_ROUTE &&
      new URL(page.url()).pathname !== route
    ) {
      throw new Error(
        'Retired editor redirected instead of rendering the not-found boundary'
      );
    }
    await assertNotFoundSurface(page);
    return;
  }

  const isDeveloperGuide = route === '/developers';
  if (
    !pageText ||
    (!isDeveloperGuide && /\b404\b|content not found/i.test(pageText))
  ) {
    throw new Error('Captured route did not render a meaningful surface');
  }
  if (!isDeveloperGuide) return;

  // The guide documents a JSON 404. Require its own heading and quickstart so
  // a soft 404 (HTTP 200 with a not-found view) still cannot certify the route.
  if (
    await page
      .getByTestId('not-found')
      .filter({ visible: true })
      .first()
      .isVisible()
  ) {
    throw new Error('Captured route did not render a meaningful surface');
  }
  await page.locator('#developers-hero-heading').waitFor({ state: 'visible' });
  await page.locator('#quickstart-heading').waitFor({ state: 'visible' });
}
