import { DOOR_REGISTRY } from '@/lib/availability/registry';

/**
 * Withheld marketing pages: routes that promise something that does not
 * exist yet. Single source for navigation, footer, flyouts, and the sitemap.
 * Tim, 2026-10-29: these come out of nav and sitemap until they are real.
 *
 * Generated from the door registry's `withheldListings`
 * (`data/availability/door-registry.json`, JOV-17792); edit entries there,
 * never here. The routes stay reachable (no 404) so existing links keep
 * working, and each page serves noindex metadata. To publish one again, ship
 * the `returnsWhen` feature and delete the entry in the same change.
 */
export interface WithheldMarketingRoute {
  readonly route: string;
  readonly reason: string;
  /** The feature that must ship before the page returns. */
  readonly returnsWhen: string;
  /** Linear-friendly note for the tracking issue. */
  readonly note: string;
  /** Set when the route redirects instead of serving its own page. */
  readonly redirectsTo?: string;
}

export const WITHHELD_MARKETING_ROUTES: readonly WithheldMarketingRoute[] =
  Object.entries(DOOR_REGISTRY.withheldListings).flatMap(([door, listing]) =>
    door.startsWith('route:')
      ? [{ route: door.slice('route:'.length), ...listing }]
      : []
  );

const WITHHELD_PATHS: ReadonlySet<string> = new Set(
  WITHHELD_MARKETING_ROUTES.map(entry => entry.route)
);

function normalize(href: string): string {
  const path = href.split(/[?#]/u)[0]?.replace(/\/+$/, '') ?? '';
  return path === '' ? '/' : path;
}

/** True for the exact withheld pathname; sub-paths are not withheld. */
export function isWithheldMarketingPath(href: string): boolean {
  return WITHHELD_PATHS.has(normalize(href));
}
