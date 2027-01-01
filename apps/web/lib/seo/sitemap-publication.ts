import { APP_ROUTES } from '@/constants/routes';
import { isIndexableCapabilityPath } from '@/data/marketing/featureAvailability';
import {
  MARKETING_ROUTE_MANIFEST,
  type RouteManifestEntry,
} from '@/data/marketing/routeManifest';
import { isOpaqueInternalProfileHandle } from '@/lib/profile/opaque-internal-profile-handle';
import { isRenderFixturePathname } from '@/lib/render-fixture-policy';
import { getSitemapExcludedPublicPaths } from '@/lib/seo/public-url-policy';

export interface SitemapManifestRoute {
  readonly url: string;
  readonly status: 'active' | 'deprecated' | 'removed';
  readonly noindex?: boolean;
  readonly aliasOf?: string;
  readonly recipeId?: string;
  readonly healthCheck?: {
    readonly expected?: 'page' | 'redirect' | 'not-found';
  };
}

export interface SitemapInventoryEntry {
  readonly url: string;
  readonly lastModified?: Date | string;
}

const COMMERCIAL_RECIPES = new Set([
  'homepage',
  'pricing',
  'artist-lp',
  'feature',
  'launch',
  'comparison',
  'seo',
]);

const AUTH_PRIVATE_PATHS = new Set(['/waitlist', '/waitlist/invite']);

export const SITEMAP_PUBLISHED_LEGAL_PATHS = [
  '/legal/privacy',
  '/legal/terms',
  '/legal/cookies',
  '/legal/dmca',
] as const;

export const SITEMAP_PUBLISHED_MACHINE_PATHS = [
  '/openapi.json',
  '/llms.txt',
  '/llms-full.txt',
] as const;

/**
 * Indexable standalone public pages that live outside the marketing route
 * manifest (for example `app/brand/page.tsx`). Keep this list exact and small.
 * JOV-16559 / JOV-18212: /brand returns 200 with index,follow and must appear
 * in the sitemap.
 */
export const SITEMAP_PUBLISHED_STANDALONE_PATHS = ['/brand'] as const;

export function isEditorialSitemapPath(path: string): boolean {
  return /^(?:\/blog|\/changelog|\/engineering)(?:\/|$)/.test(path);
}

export function toContentRevisionDate(
  value: Date | string | number | null | undefined
): Date | undefined {
  if (value == null || value === '') return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

export function latestContentRevision(
  ...values: Array<Date | string | number | null | undefined>
): Date | undefined {
  const dates = values
    .map(value => toContentRevisionDate(value))
    .filter((value): value is Date => value !== undefined);
  if (dates.length === 0) return undefined;
  return new Date(Math.max(...dates.map(date => date.getTime())));
}

export function sitemapPathname(url: string): string {
  try {
    const parsed = new URL(url, 'https://jov.ie');
    const normalized = parsed.pathname.replace(/\/+$/, '');
    return normalized === '' ? '/' : normalized;
  } catch {
    const normalized = url.split(/[?#]/u)[0]?.replace(/\/+$/, '') ?? '';
    return normalized === '' ? '/' : normalized;
  }
}

/** Resolve editorial publication before building the sitemap inventory. */
export function publicationManifest(
  hasEngineeringStories: boolean
): readonly RouteManifestEntry[] {
  return MARKETING_ROUTE_MANIFEST.map(entry =>
    entry.url === APP_ROUTES.ENGINEERING && !hasEngineeringStories
      ? { ...entry, noindex: true }
      : entry
  );
}

export function isSitemapIndexableMarketingRoute(
  entry: SitemapManifestRoute
): boolean {
  if (entry.status !== 'active' || entry.noindex || entry.aliasOf) return false;
  if (isRenderFixturePathname(entry.url)) {
    return false;
  }
  if (AUTH_PRIVATE_PATHS.has(entry.url)) return false;
  // Capability-bearing routes keep indexing eligibility as a distinct
  // decision (JOV-6216): publication ≠ indexing ≠ access.
  if (!isIndexableCapabilityPath(entry.url)) return false;
  if (
    !entry.url.includes('*') &&
    (entry.healthCheck?.expected ?? 'page') !== 'page'
  ) {
    return false;
  }
  return true;
}

export function getExactPublishedMarketingPaths(
  manifest: readonly SitemapManifestRoute[] = MARKETING_ROUTE_MANIFEST
): string[] {
  return manifest
    .filter(isSitemapIndexableMarketingRoute)
    .filter(entry => !entry.url.includes('*'))
    .map(entry => entry.url);
}

/**
 * Cited revisions for commercial hubs that have no capability binding.
 * Do not invent a date: each value is the route-manifest evidence date.
 */
const UNBOUND_COMMERCIAL_HUB_REVISIONS = {
  // EVENT 2026-10-20 artist-profile homepage.
  '/': '2026-10-20',
  // JOV-6220 source and live section census.
  '/pricing': '2026-09-29',
  // PR #22833 shared-container layout revision of the /product feature pages.
  '/product/link-analytics': '2026-10-23',
  '/product/utm-links': '2026-10-23',
  '/product/command-palette': '2026-10-23',
  '/product/release-scheduling': '2026-10-23',
  '/product/dsp-links': '2026-10-23',
  '/product/isrc': '2026-10-23',
  '/product/pre-save': '2026-10-23',
  // PR #22730 unique-OG-card revision of the prose commercial pages.
  '/about': '2026-10-23',
  '/values': '2026-12-01',
  '/support': '2026-10-23',
  '/developers': '2026-10-23',
  // PR #23608 introduces the generated agent connector docs page.
  '/developers/agents': '2026-10-29',
  // Proof-stat methodology page, generated from the stat registry.
  '/proof/methodology': '2026-10-29',
  '/api-versioning': '2026-10-23',
  '/compare': '2026-10-23',
  '/alternatives': '2026-10-23',
  // PR #22726 document-title revision.
  '/integrations': '2026-10-23',
  // Brand kit page (app/brand); first sitemap inclusion JOV-18212 / JOV-16559.
  '/brand': '2027-01-01',
} as const;

/**
 * Real content revision for a commercial hub. Capability `contentRevision`
 * wins. Unbound hubs use the cited dates above. Anything else stays undated
 * so lastmod is never request time.
 */
export function commercialHubContentRevision(
  path: string,
  capabilityRevision?: string | null
): Date | undefined {
  const revision =
    capabilityRevision ??
    UNBOUND_COMMERCIAL_HUB_REVISIONS[
      path as keyof typeof UNBOUND_COMMERCIAL_HUB_REVISIONS
    ];
  if (!revision) return undefined;
  return toContentRevisionDate(
    /^\d{4}-\d{2}-\d{2}$/.test(revision)
      ? `${revision}T00:00:00.000Z`
      : revision
  );
}

export function getPublishedCommercialHubPaths(
  manifest: readonly SitemapManifestRoute[] = MARKETING_ROUTE_MANIFEST
): string[] {
  return manifest
    .filter(isSitemapIndexableMarketingRoute)
    .filter(
      entry => !entry.url.includes('*') && !isEditorialSitemapPath(entry.url)
    )
    .filter(entry =>
      entry.recipeId ? COMMERCIAL_RECIPES.has(entry.recipeId) : true
    )
    .map(entry => entry.url);
}

export function collectSitemapInventoryViolations(
  entries: readonly SitemapInventoryEntry[],
  options: {
    readonly generatedAt?: Date;
    readonly manifest?: readonly SitemapManifestRoute[];
  } = {}
): string[] {
  const manifest = options.manifest ?? MARKETING_ROUTE_MANIFEST;
  const violations: string[] = [];
  const paths = entries.map(entry => sitemapPathname(entry.url));
  const pathSet = new Set(paths);

  for (const hub of getPublishedCommercialHubPaths(manifest)) {
    if (!pathSet.has(hub)) violations.push(`omitted commercial page: ${hub}`);
  }

  const seen = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const path = paths[index] ?? '/';
    let canonicalUrl = false;
    try {
      const parsed = new URL(entry.url);
      canonicalUrl =
        (parsed.href === entry.url || entry.url === parsed.origin) &&
        parsed.protocol === 'https:' &&
        parsed.origin === 'https://jov.ie' &&
        parsed.username === '' &&
        parsed.password === '' &&
        parsed.port === '' &&
        parsed.search === '' &&
        parsed.hash === '';
    } catch {
      // Relative and malformed values are not publishable sitemap URLs.
    }
    if (!canonicalUrl) {
      violations.push(`non-canonical url: ${entry.url}`);
    }
    if (seen.has(path)) {
      violations.push(`duplicate sitemap url: ${path}`);
    } else {
      seen.add(path);
    }
    if (manifest.some(route => route.url === path && route.aliasOf)) {
      violations.push(`alias included: ${path}`);
    }
    if (getSitemapExcludedPublicPaths().includes(path)) {
      violations.push(`non-indexable public url: ${path}`);
    }
    if (AUTH_PRIVATE_PATHS.has(path) || isRenderFixturePathname(path)) {
      violations.push(`private or fixture url included: ${path}`);
    }
    const lastmod = toContentRevisionDate(entry.lastModified);
    if (
      options.generatedAt &&
      lastmod?.getTime() === options.generatedAt.getTime()
    ) {
      violations.push(`request-time lastmod on unchanged page: ${path}`);
    }
    const handle = path.split('/').find(segment => segment.length > 0);
    if (handle && isOpaqueInternalProfileHandle(handle)) {
      violations.push(`QA identity included: ${path}`);
    }
  }

  return violations;
}
