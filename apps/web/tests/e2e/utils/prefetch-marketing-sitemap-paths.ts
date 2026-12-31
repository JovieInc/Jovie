/**
 * Node-only sitemap inventory for Playwright (not bundled into test files).
 * Reads post-build XML from `public/` (next-sitemap output), not the running
 * server — `next start` with DATABASE_URL=noop serves the index statically but
 * dynamic /sitemap-0.xml returns 503.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isRenderFixturePathname } from '@/lib/render-fixture-policy';
import { isProductionBlockedDebugPath } from '@/lib/security/production-blocked-routes';
import { getSitemapExcludedPublicPaths } from '@/lib/seo/public-url-policy';

function locPathnames(xml: string): string[] {
  return Array.from(
    xml.matchAll(/<loc>([^<]+)<\/loc>/g),
    match => new URL(match[1]).pathname
  );
}

function readSitemapXmlFile(filePath: string): string {
  if (!existsSync(filePath)) {
    throw new Error(
      `Missing sitemap file ${filePath} (run @jovie/web build first)`
    );
  }
  return readFileSync(filePath, 'utf8');
}

function resolveChildSitemapFile(
  publicDir: string,
  childPathname: string
): string {
  const base = path.basename(childPathname);
  return path.join(publicDir, base);
}

/** Chunk files only — sitemap indexes also list feeds like `/feed.xml`. */
export function isNestedSitemapPathname(pathname: string): boolean {
  return /^sitemap(-\d+)?\.xml$/i.test(path.basename(pathname));
}

/** Heading matrix paints HTML only; next-sitemap also emits JSON/XML feed URLs. */
export function isMarketingHeadingHtmlPathname(pathname: string): boolean {
  // Require a letter after the last dot so semver slugs like `26.4.217` stay HTML.
  return !/\.[a-z][a-z0-9]*$/i.test(path.basename(pathname));
}

/** Drop paths static next-sitemap emits but app/sitemap.ts never publishes. */
export function filterMarketingHeadingSitemapPathnames(
  paths: readonly string[]
): string[] {
  const excluded = new Set(getSitemapExcludedPublicPaths());
  return paths.filter(pathname => {
    if (excluded.has(pathname)) return false;
    if (isRenderFixturePathname(pathname)) return false;
    if (isProductionBlockedDebugPath(pathname)) return false;
    return true;
  });
}

export function resolveMarketingSitemapPublicDir(
  cwd = process.cwd()
): string | null {
  for (const relative of [
    'public',
    '.next/standalone/apps/web/public',
  ] as const) {
    const dir = path.join(cwd, relative);
    if (existsSync(path.join(dir, 'sitemap.xml'))) return dir;
  }
  return null;
}

/**
 * Walk sitemap XML under `publicDir`, starting at `sitemap.xml`.
 */
export function readMarketingSitemapPathnamesFromPublicDir(
  publicDir: string
): string[] {
  const xmlCache = new Map<string, string>();

  function loadXmlForPathname(pathname: string): string {
    const cached = xmlCache.get(pathname);
    if (cached) return cached;
    const filePath =
      pathname === '/sitemap.xml'
        ? path.join(publicDir, 'sitemap.xml')
        : resolveChildSitemapFile(publicDir, pathname);
    const xml = readSitemapXmlFile(filePath);
    xmlCache.set(pathname, xml);
    return xml;
  }

  function locations(pathname: string): string[] {
    const xml = loadXmlForPathname(pathname);
    const locs = locPathnames(xml);
    const paths: string[] = [];
    for (const loc of locs) {
      if (isNestedSitemapPathname(loc)) {
        paths.push(...locations(loc));
      } else if (isMarketingHeadingHtmlPathname(loc)) {
        paths.push(loc);
      }
    }
    return paths;
  }

  return filterMarketingHeadingSitemapPathnames(locations('/sitemap.xml'));
}
