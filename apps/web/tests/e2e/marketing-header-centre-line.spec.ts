import { expect, test } from './setup';

// Anonymous public header: no authenticated session needed.
test.use({ storageState: { cookies: [], origins: [] } });

// Ledger: header-single-centre-line. Every direct header item (mark, wordmark,
// nav, actions) shares one vertical centre within 0.5px.
const SELECTORS = [
  '.marketing-glass-header a[href="/"]:visible',
  '.marketing-glass-header__nav-link:visible',
  '[data-size="marketing-header"][data-variant="ghost"]:visible, .marketing-glass-header__text-link:visible',
  '.marketing-glass-header__cta:visible',
].join(', ');

for (const route of ['/', '/artist-profiles']) {
  test(`marketing header items share one centre line on ${route}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    const centres = await page.locator(SELECTORS).evaluateAll(elements =>
      elements.map(element => {
        const box = element.getBoundingClientRect();
        return box.y + box.height / 2;
      })
    );
    expect(centres.length).toBeGreaterThan(2);
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(
      0.5
    );
  });
}
