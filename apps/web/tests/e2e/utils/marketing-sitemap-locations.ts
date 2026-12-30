import sitemap from '@/app/sitemap';
import { sitemapPathname } from '@/lib/seo/sitemap-publication';

let cached: Promise<readonly string[]> | null = null;

/**
 * Pathnames from the same `app/sitemap.ts` builder the runtime serves at
 * `/sitemap.xml` and `/sitemap-0.xml`. Rendered-UI CI hammers the dev server
 * with parallel route captures; fetching the chunked sitemap over HTTP often
 * returns 503 while the catalog query runs. Tests read the builder directly.
 */
export function marketingSitemapLocations(): Promise<readonly string[]> {
  cached ??= sitemap().then(entries =>
    entries.map(entry => sitemapPathname(entry.url))
  );
  return cached;
}
