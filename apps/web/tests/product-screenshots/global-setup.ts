import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARKETING_SITEMAP_LOCATIONS_CACHE } from '../e2e/utils/marketing-sitemap-locations';
import { fetchMarketingSitemapPathnames } from '../e2e/utils/prefetch-marketing-sitemap-paths';
import { recordScreenshotRunSource } from './source-provenance';

export default async function globalSetup(): Promise<void> {
  recordScreenshotRunSource();
  const baseUrl = process.env.BASE_URL ?? 'http://127.0.0.1:3100';
  mkdirSync(path.dirname(MARKETING_SITEMAP_LOCATIONS_CACHE), {
    recursive: true,
  });
  const paths = await fetchMarketingSitemapPathnames(baseUrl);
  writeFileSync(
    MARKETING_SITEMAP_LOCATIONS_CACHE,
    JSON.stringify([...new Set(paths)].sort())
  );
}
