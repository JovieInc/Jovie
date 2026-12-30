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

const publicDir =
  process.argv[2] ?? resolveMarketingSitemapPublicDir(process.cwd());
if (!publicDir) {
  console.error(
    'No public/sitemap.xml found; run @jovie/web build before prefetch.'
  );
  process.exit(1);
}

mkdirSync(path.dirname(MARKETING_SITEMAP_LOCATIONS_CACHE), {
  recursive: true,
});
const paths = readMarketingSitemapPathnamesFromPublicDir(publicDir);
writeFileSync(
  MARKETING_SITEMAP_LOCATIONS_CACHE,
  JSON.stringify([...new Set(paths)].sort())
);
console.log(
  `Wrote ${paths.length} marketing sitemap paths to ${MARKETING_SITEMAP_LOCATIONS_CACHE}`
);
