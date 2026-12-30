// @queue-drift-baseline {"baseline":"apps/web/tests/e2e/marketing-headings.baseline.json","semantic":"exact-match","reason":"Not migrated: JOV-7772 requires stale entries to fail as well as forbidding growth relative to the base."}
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  MARKETING_EXACT_PUBLIC_ROUTE_TARGETS,
  MARKETING_ROUTE_MANIFEST,
} from '@/data/marketing/routeManifest';
import { measureHeadings } from './utils/heading-line-limits';
import { inspectRouteDom } from './utils/route-dom-detector';

const widths = [320, 390, 768, 1440, 2560];
const baselinePath = 'tests/e2e/marketing-headings.baseline.json';

function readBaseline(path: string): string[] {
  const values = JSON.parse(readFileSync(path, 'utf8'));
  expect(values).toEqual([...new Set(values)].sort());
  return values;
}

const sitemapXmlCache = new Map<string, string>();

async function sitemapGet(page: Page, path: string) {
  const backoffMs = [0, 500, 1000, 2000, 4000, 6000, 8000, 10_000];
  let response = await page.request.get(path);
  for (let i = 1; i < backoffMs.length; i++) {
    if (
      response.status() === 200 ||
      ![502, 503, 504].includes(response.status())
    ) {
      break;
    }
    await page.waitForTimeout(backoffMs[i]!);
    response = await page.request.get(path);
  }
  return response;
}

async function sitemapLocations(page: Page, path: string): Promise<string[]> {
  let xml = sitemapXmlCache.get(path);
  if (!xml) {
    const response = await sitemapGet(page, path);
    expect(response.status(), `sitemap ${path}`).toBe(200);
    xml = await response.text();
    sitemapXmlCache.set(path, xml);
  }
  const locs = Array.from(
    xml.matchAll(/<loc>([^<]+)<\/loc>/g),
    m => new URL(m[1]).pathname
  );
  const locations: string[] = [];
  for (const loc of locs) {
    if (loc.endsWith('.xml')) {
      await page.waitForTimeout(150);
      locations.push(...(await sitemapLocations(page, loc)));
    } else {
      locations.push(loc);
    }
  }
  return locations;
}

async function routes(page: Page) {
  const result = new Set(
    MARKETING_EXACT_PUBLIC_ROUTE_TARGETS.filter(
      t => t.expectedPath === t.fixturePath
    ).map(t => t.fixturePath)
  );
  const prefixes = MARKETING_ROUTE_MANIFEST.filter(
    t => t.status === 'active' && t.url.endsWith('/*')
  ).map(t => t.url.slice(0, -1));
  const locations = await sitemapLocations(page, '/sitemap.xml');
  expect(locations).toContain('/');
  for (const path of locations)
    if (prefixes.some(prefix => path.startsWith(prefix))) result.add(path);
  return [...result];
}

async function checkRoute(page: Page, route: string) {
  const findings: string[] = [];
  const legacy = route === '/' || route === '/artist-profiles';
  const sizes = [...widths];
  if (legacy) sizes.push(375, 430, 720);
  if (route === '/') sizes.push(1126);
  if (route === '/download') sizes.push(1024);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
  expect(response?.status(), route).toBe(200);
  expect(new URL(page.url()).pathname).toBe(route);
  await page.locator('main').first().waitFor({ state: 'attached' });
  for (const width of sizes) {
    const height =
      ({ 320: 740, 390: 844, 720: 450, 1126: 749 } as Record<number, number>)[
        width
      ] ?? 900;
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
    });
    const items = await page.evaluate(measureHeadings);
    const label = `${route} ${width}`;
    expect(items.length, label).toBeGreaterThan(0);
    if (legacy) {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        ),
        label
      ).toBe(true);
      expect(
        await page
          .locator(
            route === '/'
              ? '#home-hero-heading, main h2.marketing-type-section'
              : 'main h2.ap-shell-h2, main [data-testid="final-cta-headline"]'
          )
          .count(),
        label
      ).toBeGreaterThan(0);
    }
    if (legacy)
      expect(items.map(i => i.role)).toEqual(
        expect.arrayContaining(
          route === '/' ? ['h1', 'h2'] : ['h1', 'h2', 'h3']
        )
      );
    if (
      [
        '/about',
        '/ai',
        '/artist-notifications',
        '/download',
        '/launch',
      ].includes(route) &&
      [390, 1440, 1024].includes(width)
    ) {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
      expect(
        snapshot.findings.filter(f => f.kind === 'clipped-heading'),
        label
      ).toEqual([]);
      expect(
        items.find(h => h.role === 'h1')?.lines.length,
        label
      ).toBeLessThanOrEqual(2);
    }
    const seen = new Map<string, number>();
    for (const item of items) {
      const key = `${label} ${item.role} ${item.text}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      for (const issue of item.issues) {
        findings.push(
          `${key} #${n} ${issue} ${JSON.stringify(item.lines)} ${JSON.stringify(item.hidden)}`
        );
      }
    }
  }
  return findings;
}

test('marketing heading deliberate-red', async ({ page }) => {
  await page.setContent(
    '<main style="text-wrap:balance"><h1>First pair<br>Second pair<br>Third pair</h1><h2>First pair<br>Alone</h2></main>'
  );
  const items = await page.evaluate(measureHeadings);
  expect(items[0]?.issues).toEqual(expect.arrayContaining(['lines']));
  expect(items[1]?.issues).toEqual(expect.arrayContaining(['widow']));
});

test('marketing heading matrix', async ({ page, context }) => {
  const pending = await routes(page);
  const expected = readBaseline(baselinePath);
  if (process.env.HEADING_BASELINE_BASE) {
    const base = new Set(readBaseline(process.env.HEADING_BASELINE_BASE));
    expect(
      expected.filter(x => !base.has(x)),
      'Baseline additions'
    ).toEqual([]);
  }
  const actual: string[] = [];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (pending.length) {
        const route = pending.shift();
        if (!route) return;
        const tab = await context.newPage();
        try {
          actual.push(...(await checkRoute(tab, route)));
        } finally {
          await tab.close();
        }
      }
    })
  );
  expect(actual.sort(), 'Remove stale entries and fix new failures').toEqual(
    expected
  );
});
