import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const MARKETING_SITEMAP_LOCATIONS_CACHE = path.join(
  process.cwd(),
  'test-results',
  'marketing-sitemap-locations.json'
);

/**
 * Pathnames from the build's `public/sitemap*.xml` files. Populated once in
 * `tests/product-screenshots/global-setup.ts` before Playwright workers start,
 * so the heading matrix never imports `app/sitemap.ts` (server-only / DB) and
 * does not fetch chunked sitemaps while parallel captures load the dev server.
 */
export function marketingSitemapLocations(): Promise<readonly string[]> {
  if (!existsSync(MARKETING_SITEMAP_LOCATIONS_CACHE)) {
    throw new Error(
      `Missing ${MARKETING_SITEMAP_LOCATIONS_CACHE}. Run product-screenshots global setup (prefetches sitemap paths) before the heading matrix.`
    );
  }
  const values = JSON.parse(
    readFileSync(MARKETING_SITEMAP_LOCATIONS_CACHE, 'utf8')
  ) as string[];
  return Promise.resolve(values);
}
