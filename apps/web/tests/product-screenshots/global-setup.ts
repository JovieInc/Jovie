import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARKETING_SITEMAP_LOCATIONS_CACHE } from '../e2e/utils/marketing-sitemap-locations';
import {
  readMarketingSitemapPathnamesFromPublicDir,
  resolveMarketingSitemapPublicDir,
} from '../e2e/utils/prefetch-marketing-sitemap-paths';
import { recordScreenshotRunSource } from './source-provenance';

export default async function globalSetup(): Promise<void> {
  recordScreenshotRunSource();
  if (existsSync(MARKETING_SITEMAP_LOCATIONS_CACHE)) {
    return;
  }
  const publicDir = resolveMarketingSitemapPublicDir(process.cwd());
  if (!publicDir) {
    throw new Error(
      `Missing built sitemap under public/ (and no ${MARKETING_SITEMAP_LOCATIONS_CACHE}). Run @jovie/web build or write-marketing-sitemap-locations-cache.ts first.`
    );
  }
  mkdirSync(path.dirname(MARKETING_SITEMAP_LOCATIONS_CACHE), {
    recursive: true,
  });
  const paths = readMarketingSitemapPathnamesFromPublicDir(publicDir);
  writeFileSync(
    MARKETING_SITEMAP_LOCATIONS_CACHE,
    JSON.stringify([...new Set(paths)].sort())
  );
}
