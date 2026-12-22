import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A page with `generateStaticParams` (or `force-static`) is rendered as static
 * output, on demand for unknown params. Reading `searchParams`, headers or
 * cookies during that render throws DYNAMIC_SERVER_USAGE and production serves
 * a 500, while a unit test that calls the page function directly still passes.
 * That shipped in #28263: every short track link on jov.ie returned 500.
 */
const APP_ROOT = join(__dirname, '../../../app');

const STATIC_MARKERS = [
  /export\s+(?:async\s+)?function\s+generateStaticParams\b/,
  /export\s+const\s+generateStaticParams\b/,
  /export\s+const\s+dynamic\s*=\s*['"]force-static['"]/,
];
const FORCE_DYNAMIC = /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/;
const REQUEST_APIS: readonly (readonly [string, RegExp])[] = [
  ['searchParams', /\bsearchParams\b/],
  ['next/headers', /from\s+['"]next\/headers['"]/],
  ['connection()', /\bconnection\(\)/],
  ['unstable_noStore', /\bunstable_noStore\b/],
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function requestApisRead(
  pageSource: string,
  layoutSources: readonly string[] = []
): string[] {
  const page = stripComments(pageSource);
  if (FORCE_DYNAMIC.test(page)) return [];
  if (!STATIC_MARKERS.some(marker => marker.test(page))) return [];
  return REQUEST_APIS.filter(([, pattern]) =>
    [page, ...layoutSources.map(stripComments)].some(source =>
      pattern.test(source)
    )
  ).map(([name]) => name);
}

function listPages(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listPages(path);
    return entry.name === 'page.tsx' ? [path] : [];
  });
}

function ancestorLayouts(page: string): string[] {
  const layouts: string[] = [];
  for (
    let directory = dirname(page);
    directory.startsWith(APP_ROOT);
    directory = dirname(directory)
  ) {
    const layout = join(directory, 'layout.tsx');
    if (existsSync(layout)) layouts.push(readFileSync(layout, 'utf8'));
  }
  return layouts;
}

describe('static routes never read the request', () => {
  it('keeps request APIs out of every generateStaticParams and force-static page', () => {
    const pages = listPages(APP_ROOT);
    const offenders = pages.flatMap(page => {
      const apis = requestApisRead(
        readFileSync(page, 'utf8'),
        ancestorLayouts(page)
      );
      return apis.length > 0
        ? [`${relative(APP_ROOT, page)}: ${apis.join(', ')}`]
        : [];
    });

    expect(pages.length).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });

  it('flags the shape that broke short track links', () => {
    const isr = `export const revalidate = 300;
      export async function generateStaticParams() { return []; }`;
    expect(
      requestApisRead(`${isr}
        export default async function Page({ searchParams }) {
          return (await searchParams) ?? {};
        }`)
    ).toEqual(['searchParams']);
    expect(
      requestApisRead(isr, [`import { cookies } from 'next/headers';`])
    ).toEqual(['next/headers']);
  });

  it('ignores comments and pages that render per request', () => {
    expect(
      requestApisRead(`// never read searchParams here
        export function generateStaticParams() { return []; }`)
    ).toEqual([]);
    expect(
      requestApisRead(`export const dynamic = 'force-dynamic';
        export function generateStaticParams() { return []; }
        const { q } = await searchParams;`)
    ).toEqual([]);
    expect(requestApisRead('const { q } = await searchParams;')).toEqual([]);
  });
});
