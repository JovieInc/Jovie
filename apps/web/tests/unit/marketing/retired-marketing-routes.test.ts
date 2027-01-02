import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import { MARKETING_FOOTER_COLUMNS } from '@/data/marketingFooterColumns';
import {
  MARKETING_CUSTOMERS_FLYOUT,
  MARKETING_DEVELOPER_LINK,
  MARKETING_LEGAL_LINKS,
  MARKETING_NAV_LINKS,
  MARKETING_NAV_UTILITIES,
  MARKETING_TOOLS_FLYOUT_LINKS,
} from '@/data/marketingNavigation';
import { PRODUCT_EXPLORE_GROUPS } from '@/data/productExploreLinks';
import {
  findRetiredMarketingRedirect,
  isRetiredMarketingPath,
  RETIRED_MARKETING_REDIRECTS,
} from '@/lib/routing/retired-marketing-routes';

const WEB_ROOT = path.resolve(__dirname, '../../..');
const APP_DIR = path.join(WEB_ROOT, 'app');

interface NextRedirect {
  readonly source: string;
  readonly destination: string;
  readonly permanent?: boolean;
  readonly statusCode?: number;
}

async function loadNextRedirects(): Promise<readonly NextRedirect[]> {
  const nextConfigModule = await import('../../../next.config.js');
  const nextConfig = nextConfigModule.default ?? nextConfigModule;
  return (await nextConfig.redirects()) as NextRedirect[];
}

function concretePath(source: string): string {
  return source.replace(/\/:[A-Za-z]+\*$/u, '/example');
}

function matchesSource(source: string, pathname: string): boolean {
  const wildcard = /^(.*)\/:[A-Za-z]+\*$/u.exec(source);
  if (!wildcard) return source === pathname;
  const prefix = wildcard[1] ?? '';
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isLivePage(pathname: string): boolean {
  return MARKETING_ROUTE_MANIFEST.some(entry => {
    if (entry.status !== 'active') return false;
    if ((entry.healthCheck?.expected ?? 'page') !== 'page') return false;
    if (entry.url === pathname) return true;
    return (
      entry.url.endsWith('/*') &&
      pathname.startsWith(entry.url.slice(0, -1)) &&
      entry.healthCheck?.path === pathname
    );
  });
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/u.test(name) && !/\.(test|spec|stories)\.tsx?$/u.test(name)
      ? [full]
      : [];
  });
}

describe('retired marketing routes (JOV-17954)', () => {
  it('ships every retired route as a permanent redirect that next.config hits first', async () => {
    const redirects = await loadNextRedirects();
    for (const retired of RETIRED_MARKETING_REDIRECTS) {
      const probe = concretePath(retired.source);
      const first = redirects.find(redirect =>
        matchesSource(redirect.source, probe)
      );
      expect(first, retired.source).toBeDefined();
      expect(findRetiredMarketingRedirect(probe)).toEqual(
        expect.objectContaining({ destination: first?.destination })
      );
      expect(first?.permanent, retired.source).toBe(true);
    }
  });

  it('redirects in one hop to a live page, never to another redirect or a 404', async () => {
    const redirects = await loadNextRedirects();
    for (const retired of RETIRED_MARKETING_REDIRECTS) {
      const destination = retired.destination;
      expect(
        redirects.some(redirect => matchesSource(redirect.source, destination)),
        `${retired.source} -> ${destination} hops again`
      ).toBe(false);
      expect(isRetiredMarketingPath(destination), destination).toBe(false);
      expect(
        isLivePage(destination),
        `${retired.source} -> ${destination} is not a live page`
      ).toBe(true);
    }
  });

  it('keeps retired routes out of the header, footer and product links', () => {
    const hrefs = [
      ...MARKETING_NAV_LINKS,
      ...MARKETING_CUSTOMERS_FLYOUT.links,
      ...MARKETING_NAV_UTILITIES,
      ...MARKETING_TOOLS_FLYOUT_LINKS,
      MARKETING_DEVELOPER_LINK,
      ...MARKETING_FOOTER_COLUMNS.flatMap(column => column.links),
      ...MARKETING_LEGAL_LINKS,
      ...PRODUCT_EXPLORE_GROUPS.flatMap(group => group.links),
    ].map(link => link.href);
    expect(hrefs.filter(isRetiredMarketingPath)).toEqual([]);
  });

  it('keeps retired routes out of app links', () => {
    const retiredRouteKeys = Object.entries(APP_ROUTES)
      .filter(([, value]) => isRetiredMarketingPath(value))
      .map(([key]) => key);
    const roots = ['app/app', 'components/dashboard', 'components/features'];
    const offenders = roots
      .map(root => path.join(WEB_ROOT, root))
      .filter(existsSync)
      .flatMap(sourceFiles)
      .flatMap(file => {
        const source = readFileSync(file, 'utf8');
        const keyHits = retiredRouteKeys.filter(key =>
          new RegExp(`APP_ROUTES\\.${key}\\b`, 'u').test(source)
        );
        const literalHits = [
          ...source.matchAll(/href=['"{`]+(\/[a-z0-9/-]*)/gu),
        ]
          .map(match => match[1] ?? '')
          .filter(isRetiredMarketingPath);
        return [...keyHits, ...literalHits].map(
          hit => `${path.relative(WEB_ROOT, file)}: ${hit}`
        );
      });
    expect(offenders).toEqual([]);
  });

  it('has a page file for every route manifest entry', () => {
    const missing = MARKETING_ROUTE_MANIFEST.filter(
      entry => !existsSync(path.join(APP_DIR, entry.glob))
    ).map(entry => entry.glob);
    expect(missing).toEqual([]);
  });

  it('marks a retired route whose page still exists as a deprecated redirect', () => {
    for (const entry of MARKETING_ROUTE_MANIFEST) {
      const probe = entry.healthCheck?.path ?? entry.url;
      const retired = findRetiredMarketingRedirect(probe);
      if (!retired) continue;
      expect(entry.status, entry.glob).toBe('deprecated');
      expect(entry.healthCheck).toMatchObject({
        expected: 'redirect',
        allowedFinalPaths: [retired.destination],
      });
    }
  });
});
