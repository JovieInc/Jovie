/**
 * CI: snapshot sitemap pathnames before git clean drops build `public/` XML.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MARKETING_SITEMAP_LOCATIONS_CACHE } from '../tests/e2e/utils/marketing-sitemap-locations';
import {
  readMarketingSitemapPathnamesFromPublicDir,
  resolveMarketingSitemapPublicDir,
} from '../tests/e2e/utils/prefetch-marketing-sitemap-paths';

export function writeMarketingSitemapLocationsCache(
  publicDir: string,
  cwd: string = process.cwd()
): string[] {
  mkdirSync(path.dirname(MARKETING_SITEMAP_LOCATIONS_CACHE), {
    recursive: true,
  });
  const paths = readMarketingSitemapPathnamesFromPublicDir(publicDir);
  const sorted = [...new Set(paths)].sort();
  writeFileSync(MARKETING_SITEMAP_LOCATIONS_CACHE, JSON.stringify(sorted));
  return sorted;
}

export function runWriteMarketingSitemapLocationsCacheFromArgv(
  argv: string[]
): 0 | 1 {
  const publicDir = argv[2] ?? resolveMarketingSitemapPublicDir(process.cwd());
  if (!publicDir) {
    return 1;
  }
  const paths = writeMarketingSitemapLocationsCache(publicDir);
  console.log(
    `Wrote ${paths.length} marketing sitemap paths to ${MARKETING_SITEMAP_LOCATIONS_CACHE}`
  );
  return 0;
}

if (!process.env.VITEST) {
  const code = runWriteMarketingSitemapLocationsCacheFromArgv(process.argv);
  if (code !== 0) process.exit(code);
}
