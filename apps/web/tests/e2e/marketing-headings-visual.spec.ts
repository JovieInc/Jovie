// @queue-drift-baseline {"baseline":"apps/web/tests/e2e/marketing-headings.baseline.json","semantic":"exact-match","reason":"Not migrated: JOV-7772 requires stale entries to fail as well as forbidding growth relative to the base."}
import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  MARKETING_EXACT_PUBLIC_ROUTE_TARGETS,
  MARKETING_ROUTE_MANIFEST,
} from '@/data/marketing/routeManifest';
import {
  listMarketingHeadingMatrixDecorativeHeadings,
  MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR,
  measureHeadings,
} from './utils/heading-line-limits';
import {
  defaultMarketingHeadingContentTypeProbe,
  filterMarketingHeadingRoutesByResponseContentType,
} from './utils/marketing-heading-html-routes';
import {
  filterBaselineToRoutes,
  filterVolatileMarketingHeadingRoutes,
  type HeadingMatrixScope,
  headingMatrixConcurrency,
  headingMatrixScope,
  headingMatrixTestTimeoutMs,
  mapWithConcurrency,
  resolveHeadingMatrixRoutes,
} from './utils/marketing-heading-matrix-routes';
import { marketingSitemapLocations } from './utils/marketing-sitemap-locations';
import { inspectRouteDom } from './utils/route-dom-detector';

const widths = [320, 390, 768, 1440, 2560];
const baselinePath = 'tests/e2e/marketing-headings.baseline.json';

const decorativeInventoryPhoneRoutes = new Set([
  '/artist-profiles',
  '/solutions/artists',
]);

function readBaseline(path: string): string[] {
  const values = JSON.parse(readFileSync(path, 'utf8'));
  expect(values).toEqual([...new Set(values)].sort());
  return values;
}

async function allMarketingRoutes() {
  const result = new Set(
    MARKETING_EXACT_PUBLIC_ROUTE_TARGETS.filter(
      t => t.expectedPath === t.fixturePath
    ).map(t => t.fixturePath)
  );
  const prefixes = MARKETING_ROUTE_MANIFEST.filter(
    t => t.status === 'active' && t.url.endsWith('/*')
  ).map(t => t.url.slice(0, -1));
  const locations = await marketingSitemapLocations();
  expect(locations).toContain('/');
  for (const path of locations)
    if (prefixes.some(prefix => path.startsWith(prefix))) result.add(path);
  const volatile = await filterVolatileMarketingHeadingRoutes([...result]);
  const baseUrl = process.env.BASE_URL;
  if (!baseUrl?.trim()) {
    throw new Error(
      'BASE_URL is required so the heading matrix can drop non-HTML sitemap routes'
    );
  }
  return filterMarketingHeadingRoutesByResponseContentType(
    volatile,
    pathname => defaultMarketingHeadingContentTypeProbe(baseUrl, pathname),
    headingMatrixConcurrency()
  );
}

function matrixNavigationWait(_scope: HeadingMatrixScope) {
  return 'load';
}

async function checkRoute(
  page: Page,
  route: string,
  scope: HeadingMatrixScope
) {
  const findings: string[] = [];
  const legacy = route === '/' || route === '/artist-profiles';
  const sizes = [...widths];
  if (legacy) sizes.push(375, 430, 720);
  if (route === '/') sizes.push(1126);
  if (route === '/download') sizes.push(1024);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  const response = await page.goto(route, {
    waitUntil: matrixNavigationWait(scope),
  });
  expect(response?.status(), route).toBe(200);
  expect(new URL(page.url()).pathname).toBe(route);
  await page
    .locator('main')
    .first()
    .waitFor({
      state: 'attached',
      timeout: scope === 'pr' ? 45_000 : 30_000,
    });
  await page
    .locator('main h1, main h2, main h3')
    .first()
    .waitFor({ state: 'visible', timeout: scope === 'pr' ? 12_000 : 20_000 });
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

async function checkRouteOnFreshPage(
  context: BrowserContext,
  route: string,
  scope: HeadingMatrixScope
) {
  const page = await context.newPage();
  // screenshots project caps actionTimeout at 30s; matrix waits need more on CI.
  page.setDefaultTimeout(scope === 'pr' ? 60_000 : 90_000);
  try {
    return await checkRoute(page, route, scope);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`marketing heading matrix route ${route}: ${detail}`, {
      cause: error,
    });
  } finally {
    await page.close();
  }
}

test('marketing heading decorative preview exemption', async ({ page }) => {
  await page.setContent(`
    <main>
      <h1>Page title</h1>
      <div data-marketing-heading-matrix-decorative>
        <h2 style="width:60px;overflow:hidden">Night Ferry inside phone</h2>
      </div>
      <div inert style="width:60px;overflow:hidden">
        <h2>Inert but counted</h2>
      </div>
    </main>
  `);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const items = await page.evaluate(measureHeadings);
  expect(items.map(i => i.text)).toEqual(['Page title', 'Inert but counted']);
});

test('marketing heading line assembly avoids duplicate tokens', async ({
  page,
}) => {
  await page.setContent(
    '<main><h1 style="text-wrap:balance;max-width:18rem">Free smart links from the terminal.</h1></main>'
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  });
  const items = await page.evaluate(measureHeadings);
  const joined = items[0]?.lines.join(' ') ?? '';
  expect(joined).not.toMatch(/(\w{2,})\1/);
  expect(joined).toContain('terminal');
});

test('marketing heading deliberate-red', async ({ page }) => {
  await page.setContent(
    '<main style="text-wrap:balance"><h1>First pair<br>Second pair<br>Third pair</h1><h2>First pair<br>Alone</h2></main>'
  );
  const items = await page.evaluate(measureHeadings);
  expect(items[0]?.issues).toEqual(expect.arrayContaining(['lines']));
  expect(items[1]?.issues).toEqual(expect.arrayContaining(['widow']));
});

test('marketing heading matrix', async ({ context }) => {
  const scope = headingMatrixScope();
  const started = Date.now();
  const allRoutes = await allMarketingRoutes();
  const routeList = resolveHeadingMatrixRoutes(allRoutes);
  const concurrency = headingMatrixConcurrency();
  test.setTimeout(headingMatrixTestTimeoutMs(routeList.length, scope));

  const expectedAll = readBaseline(baselinePath);
  const expected = filterBaselineToRoutes(expectedAll, routeList);

  if (process.env.HEADING_BASELINE_BASE) {
    const baseAll = readBaseline(process.env.HEADING_BASELINE_BASE);
    const base = new Set(filterBaselineToRoutes(baseAll, routeList));
    expect(
      expected.filter(x => !base.has(x)),
      'Baseline additions'
    ).toEqual([]);
  }

  const chunks = await mapWithConcurrency(routeList, concurrency, route =>
    checkRouteOnFreshPage(context, route, scope)
  );
  const actual = chunks.flat();

  expect(actual.sort(), 'Remove stale entries and fix new failures').toEqual(
    expected.sort()
  );

  console.log(
    JSON.stringify({
      kind: 'marketing-heading-matrix',
      scope,
      routes: routeList.length,
      concurrency,
      elapsedMs: Date.now() - started,
    })
  );
});

test('marketing heading decorative inventory', async ({ context }) => {
  test.skip(!process.env.MARKETING_HEADING_MATRIX_LIST_DECORATIVE);
  const routes = await allMarketingRoutes();
  const routeList = resolveHeadingMatrixRoutes(routes);
  test.setTimeout(Math.max(600_000, routeList.length * 8_000));
  const inventory: Array<{
    route: string;
    headings: ReturnType<typeof listMarketingHeadingMatrixDecorativeHeadings>;
  }> = [];
  for (const route of routeList) {
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route, { waitUntil: 'load' });
    await page
      .locator('main')
      .first()
      .waitFor({ state: 'attached', timeout: 30_000 });
    if (decorativeInventoryPhoneRoutes.has(route)) {
      await page
        .locator(MARKETING_HEADING_MATRIX_DECORATIVE_SELECTOR)
        .first()
        .waitFor({ state: 'attached', timeout: 20_000 });
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const headings = await page.evaluate(
      listMarketingHeadingMatrixDecorativeHeadings
    );
    if (headings.length) inventory.push({ route, headings });
    await page.close();
  }
  console.log(
    JSON.stringify({
      kind: 'marketing-heading-matrix-decorative-inventory',
      routes: routeList.length,
      inventory,
    })
  );
});
