import type { Page } from '@playwright/test';
import { expect, test } from './setup';

/**
 * One public frame (prod page reviewer, 2026-11-29): every public page and
 * every public 404 renders the canonical marketing header (same links, same
 * CTA), the canonical footer (same link count, no CTA band) and puts its
 * content on the one shared page column.
 *
 * At 1440 the column is the `.marketing-chrome` v3 column: 1248px of content,
 * so the content edge sits at x = 96 (MarketingChrome.css).
 */

const VIEWPORT = { width: 1440, height: 900 } as const;
const COLUMN_EDGE_AT_1440 = 96;
const EDGE_TOLERANCE_PX = 4;

const HEADER_LINKS = ['For artists', 'Product', 'Pricing'] as const;
const HEADER_CTA = 'Claim your profile';

/** The reference page for the canonical footer. */
const REFERENCE_ROUTE = '/pricing';

/**
 * Each public page and the element whose left edge is its content edge.
 * Legal documents open with a contents rail, so the document column is the
 * edge there. The homepage and pricing heroes are centred compositions, so
 * they check the frame only.
 */
const PUBLIC_PAGES: readonly { route: string; edge: string | null }[] = [
  { route: '/', edge: null },
  { route: '/pricing', edge: null },
  { route: '/artist-profiles', edge: 'main h1' },
  { route: '/solutions/artists', edge: 'main h1' },
  { route: '/brand', edge: 'main h1' },
  { route: '/support', edge: 'main h1' },
  { route: '/changelog', edge: 'main h1' },
  { route: '/legal/terms', edge: 'main .public-legal-content' },
];

/** One probe per not-found boundary a public URL can land on. */
const NOT_FOUND_PROBES = [
  '/playlists', // no published playlists in the empty fixture
  '/blog/nope-public-frame', // (marketing) not-found
  '/playlists/nope-public-frame', // [username]/[slug] not-found
  '/legal/nope-public-frame', // [username]/[slug] not-found
  '/nope-public-frame-404', // [username] not-found
] as const;

async function footerLinkCount(page: Page): Promise<number> {
  return page.getByTestId('marketing-footer').locator('a[href]').count();
}

async function expectCanonicalHeader(page: Page) {
  const banner = page.getByRole('banner').first();
  await expect(banner).toBeVisible();
  for (const label of HEADER_LINKS) {
    await expect(
      banner.getByRole('link', { name: label, exact: true }).first()
    ).toBeVisible();
  }
  await expect(
    banner.getByRole('link', { name: HEADER_CTA, exact: true }).first()
  ).toBeVisible();
  await expect(
    banner.getByRole('link', { name: 'Claim your free profile' })
  ).toHaveCount(0);
}

async function expectCanonicalFooter(page: Page, expectedLinks: number) {
  const footer = page.getByTestId('marketing-footer');
  await expect(footer).toBeVisible();
  await expect(footer).toHaveAttribute('data-footer-variant', 'expanded');
  await expect(page.getByTestId('marketing-footer-cta')).toHaveCount(0);
  expect(await footerLinkCount(page)).toBe(expectedLinks);
}

test.describe('one public frame', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  let canonicalFooterLinks = 0;

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage({ viewport: VIEWPORT });
    await page.goto(REFERENCE_ROUTE);
    await page.waitForLoadState('networkidle');
    canonicalFooterLinks = await footerLinkCount(page);
    await page.close();
    expect(canonicalFooterLinks).toBeGreaterThan(0);
  });

  for (const { route, edge } of PUBLIC_PAGES) {
    test(`${route} uses the canonical header, footer and column`, async ({
      page,
    }) => {
      await page.setViewportSize(VIEWPORT);
      const response = await page.goto(route);
      expect(response?.status()).toBeLessThan(400);
      await page.waitForLoadState('networkidle');

      await expectCanonicalHeader(page);
      await expectCanonicalFooter(page, canonicalFooterLinks);

      if (edge) {
        const content = page.locator(edge).first();
        await expect(content).toBeVisible();
        const box = await content.boundingBox();
        expect(box, `${route} content box`).not.toBeNull();
        expect(
          Math.abs((box?.x ?? 0) - COLUMN_EDGE_AT_1440),
          `${route} content edge ${box?.x}px, expected ${COLUMN_EDGE_AT_1440}px`
        ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      }

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  for (const probe of NOT_FOUND_PROBES) {
    test(`${probe} renders the one 404 in the canonical frame`, async ({
      page,
    }) => {
      await page.setViewportSize(VIEWPORT);
      const response = await page.goto(probe);
      expect(response?.status()).toBe(404);
      await page.waitForLoadState('networkidle');

      await expect(page).toHaveTitle('Jovie');
      await expectCanonicalHeader(page);
      await expectCanonicalFooter(page, canonicalFooterLinks);

      const notFound = page.getByTestId('not-found');
      await expect(notFound).toBeVisible();
      await expect(notFound.getByText('404')).toBeVisible();
      await expect(
        notFound.getByRole('link', { name: 'Go home', exact: true })
      ).toBeVisible();
    });
  }
});

/**
 * No public page offers a native pre-save, because no button does one
 * (JOV-16560). The line that says what the release page does instead is on
 * screen and fits, on a phone and on a computer.
 */
const RELEASE_PAGE_LINES = [
  { route: '/brand', line: /countdown pages, launch tasks/ },
  {
    route: '/product/pre-save',
    line: /Nothing is saved to their Spotify or Apple Music library/,
  },
] as const;

test.describe('what the release page does', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const { route, line } of RELEASE_PAGE_LINES) {
    for (const width of [390, 1440]) {
      test(`${route} says it in full at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(route);
        const text = page.getByText(line).first();
        await text.scrollIntoViewIfNeeded();
        await expect(text).toBeVisible();
        const box = await text.boundingBox();
        expect(box).not.toBeNull();
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      });
    }
  }
});
