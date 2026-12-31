import { APP_ROUTES } from '@/constants/routes';
import { hasPublishedEngineeringStories } from '@/lib/engineering-publication';

/** Fixed smoke routes on every PR heading-matrix run (JOV-7772). */
export const HEADING_MATRIX_SMOKE_ROUTES = [
  '/',
  '/pricing',
  '/download',
] as const;

export type HeadingMatrixScope = 'pr' | 'full';

export function headingMatrixScope(): HeadingMatrixScope {
  return process.env.MARKETING_HEADING_MATRIX_SCOPE === 'pr' ? 'pr' : 'full';
}

/**
 * Drops routes the app does not paint at their URL (JOV-18212): an empty
 * engineering index redirects to changelog, and the sitemap omits /engineering
 * in that state — the full matrix must match.
 */
export async function filterVolatileMarketingHeadingRoutes(
  routes: readonly string[]
): Promise<string[]> {
  if (await hasPublishedEngineeringStories()) return [...routes];
  return routes.filter(route => route !== APP_ROUTES.ENGINEERING);
}

/** Map an app-router marketing page file to a URL path. */
export function marketingPageRouteForFile(file: string): string | null {
  const m =
    /^apps\/web\/app\/(.+)\/page\.(?:tsx|ts|jsx|js|mdx)$/.exec(file) ??
    (/^apps\/web\/app\/page\.(?:tsx|ts)$/.test(file) ? [file, ''] : null);
  if (!m) return null;
  const segments = m[1] ? m[1].split('/') : [];
  if (
    segments.some(
      s => s.startsWith('[') || s.startsWith('@') || s.startsWith('_')
    )
  )
    return null;
  const kept = segments.filter(s => !/^\(.+\)$/.test(s));
  return `/${kept.join('/')}`.replace(/\/$/, '') || '/';
}

export function selectPrHeadingMatrixRoutes(input: {
  captureRoutes: string[];
  changedFiles: string[];
}): string[] {
  const routes = new Set<string>(HEADING_MATRIX_SMOKE_ROUTES);
  for (const route of input.captureRoutes) routes.add(route);
  for (const file of input.changedFiles) {
    const route = marketingPageRouteForFile(file);
    if (route) routes.add(route);
  }
  return [...routes].sort();
}

export function resolveHeadingMatrixRoutes(allRoutes: string[]): string[] {
  if (headingMatrixScope() === 'full') return [...allRoutes].sort();
  const raw = process.env.MARKETING_HEADING_MATRIX_ROUTES;
  if (!raw?.trim())
    return selectPrHeadingMatrixRoutes({ captureRoutes: [], changedFiles: [] });
  const touched = JSON.parse(raw) as string[];
  const allowed = new Set(allRoutes);
  return [...new Set(touched)].filter(r => allowed.has(r)).sort();
}

/** Baseline entries look like `/path 320 h1 …`. */
export function filterBaselineToRoutes(
  entries: string[],
  routeList: string[]
): string[] {
  const byLength = [...routeList].sort((a, b) => b.length - a.length);
  return entries.filter(entry => {
    for (const route of byLength) {
      if (entry === route || entry.startsWith(`${route} `)) return true;
    }
    return false;
  });
}

export function headingMatrixTestTimeoutMs(
  routeCount: number,
  scope: HeadingMatrixScope
): number {
  if (scope === 'pr') {
    return Math.min(9 * 60_000, Math.max(120_000, routeCount * 40_000));
  }
  return Math.min(18 * 60_000, Math.max(180_000, (routeCount / 5) * 45_000));
}

export const DEFAULT_HEADING_MATRIX_CONCURRENCY = 5;

export function headingMatrixConcurrency(): number {
  const n = Number.parseInt(
    process.env.MARKETING_HEADING_MATRIX_CONCURRENCY ?? '',
    10
  );
  if (Number.isFinite(n) && n >= 1 && n <= 8) return n;
  if (headingMatrixScope() === 'pr') {
    return process.env.CI ? 3 : 6;
  }
  return DEFAULT_HEADING_MATRIX_CONCURRENCY;
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        results[index] = await work(items[index] as T);
      }
    })
  );
  return results;
}
