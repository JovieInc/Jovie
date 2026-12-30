import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARKETING_SITEMAP_LOCATIONS_CACHE } from '../e2e/utils/marketing-sitemap-locations';
import { readMarketingSitemapPathnamesFromPublicDir } from '../e2e/utils/prefetch-marketing-sitemap-paths';
import { recordScreenshotRunSource } from './source-provenance';

export default async function globalSetup(): Promise<void> {
  recordScreenshotRunSource();
  const publicDir = path.join(process.cwd(), 'public');
  mkdirSync(path.dirname(MARKETING_SITEMAP_LOCATIONS_CACHE), {
    recursive: true,
  });
  const paths = readMarketingSitemapPathnamesFromPublicDir(publicDir);
  writeFileSync(
    MARKETING_SITEMAP_LOCATIONS_CACHE,
    JSON.stringify([...new Set(paths)].sort())
  );
}
