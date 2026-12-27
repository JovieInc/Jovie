import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({
  colorScheme: 'dark',
  storageState: { cookies: [], origins: [] },
});

test('centers the release report and preserves desktop geometry on wide screens', async ({
  page,
}) => {
  await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);

  const report = page.getByRole('main').locator('dl');
  let desktopWidth = 0;
  for (const width of [390, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    await expect(report).toBeVisible();
    const bounds = await report.boundingBox();
    if (!bounds) throw new Error('Missing release results');
    expect(
      Math.abs(bounds.x + bounds.width / 2 - width / 2)
    ).toBeLessThanOrEqual(1);
    if (width === 1440) desktopWidth = bounds.width;
    if (width === 2560) expect(bounds.width).toBe(desktopWidth);
    for (const heading of await page.locator('main h1,main h2').all()) {
      expect(
        await heading.evaluate(
          el =>
            el.offsetHeight / Number.parseFloat(getComputedStyle(el).lineHeight)
        )
      ).toBeLessThan(2.1);
    }
  }
});
