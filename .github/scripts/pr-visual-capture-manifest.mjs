import { hasLaunchCaptureState } from './pr-visual-capture-launch.mjs';
import { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
import {
  LINKS_CAPTURE_ROUTE,
  LINKS_CAPTURE_SELECTED_TITLE,
} from './pr-visual-links-capture.mjs';
import { hasPeopleCaptureState } from './pr-visual-people-capture.mjs';
import { captureStoryId } from './pr-visual-story-capture.mjs';

export const CAPTURE_VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
export const REQUIRED_CAPTURE_VIEWPORTS = Object.keys(CAPTURE_VIEWPORTS);

/**
 * Validate that a capture manifest proves every requested route at every
 * required viewport. A partial manifest is evidence of a failed capture, not
 * a successful run with fewer screenshots.
 *
 * @param {{ routes?: unknown, viewports?: unknown, captures?: unknown }} manifest
 * @param {{ routes?: string[], viewportNames?: string[] }} [expected]
 */
export function validateCaptureManifest(manifest, expected = {}) {
  const routes = expected.routes ?? manifest?.routes;
  const viewportNames =
    expected.viewportNames ??
    (manifest?.viewports && typeof manifest.viewports === 'object'
      ? Object.keys(manifest.viewports)
      : REQUIRED_CAPTURE_VIEWPORTS);
  const captures = Array.isArray(manifest?.captures) ? manifest.captures : [];
  const failures = [];

  if (!Array.isArray(routes) || routes.length === 0)
    failures.push('no required routes');
  if (!Array.isArray(viewportNames) || viewportNames.length === 0)
    failures.push('no required viewports');
  // The plan, including both requested viewports, bounds admissible evidence.
  // A valid change can affect more than seven distinct surfaces.
  const expectedTargets = new Set(
    (Array.isArray(routes) ? routes : []).flatMap(route =>
      (Array.isArray(viewportNames) ? viewportNames : []).map(
        viewport => `${route}::${viewport}`
      )
    )
  );
  if (captures.length > expectedTargets.size)
    failures.push(`too many captures: ${captures.length}`);

  const byTarget = new Map();
  for (const capture of captures) {
    if (!capture || typeof capture !== 'object') continue;
    const key = `${capture.route ?? ''}::${capture.viewport ?? ''}`;
    if (!expectedTargets.has(key)) failures.push(`unexpected capture ${key}`);
    if (byTarget.has(key)) failures.push(`duplicate capture ${key}`);
    byTarget.set(key, capture);
  }

  for (const route of Array.isArray(routes) ? routes : []) {
    for (const viewport of Array.isArray(viewportNames) ? viewportNames : []) {
      const key = `${route}::${viewport}`;
      const capture = byTarget.get(key);
      if (!capture) {
        failures.push(`missing capture ${key}`);
        continue;
      }
      if (capture.status !== 'captured')
        failures.push(`failed capture ${key}: ${capture.error ?? 'unknown'}`);
      if (
        route === CONTACTS_CAPTURE_ROUTE &&
        (capture.observed?.state !== 'contacts-selected-detail' ||
          !String(capture.observed?.selectedContact ?? '').trim())
      )
        failures.push(`missing selected Contacts detail ${key}`);
      if (
        route === LINKS_CAPTURE_ROUTE &&
        (capture.observed?.state !== 'links-inspector-tabs' ||
          capture.observed?.selectedLink !== LINKS_CAPTURE_SELECTED_TITLE)
      )
        failures.push(`missing selected Links inspector ${key}`);
      const storyId = captureStoryId(route);
      if (storyId && capture.observed?.storyId !== storyId)
        failures.push(`missing observed story ${key}`);
      if (!hasLaunchCaptureState(route, capture.observed))
        failures.push(`missing populated launch presentation ${key}`);
      if (!hasPeopleCaptureState(route, capture.observed, viewport))
        failures.push(`missing primary people-table presentation ${key}`);
      if (typeof capture.path !== 'string' || capture.path.length === 0)
        failures.push(`missing artifact path ${key}`);
    }
  }

  return { ok: failures.length === 0, failures };
}
