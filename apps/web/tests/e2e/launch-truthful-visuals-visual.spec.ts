import { expect, test } from './setup';

/**
 * /launch shows real product captures from the screenshot catalog, never a
 * hand-built browser frame or table (JOV truthful-visuals baseline). Each slot
 * must render a loaded catalog image at phone and desktop width.
 */

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const CAPTURE_SLOTS = [
  'launch-profile-stage',
  'launch-smart-links-capture',
  'launch-audience-capture',
] as const;

test.describe('/launch renders real product captures', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: every capture slot is a loaded catalog image`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.goto('/launch');
      await page.waitForLoadState('networkidle');

      for (const slot of CAPTURE_SLOTS) {
        const image = page.getByTestId(slot).locator('img').first();
        await image.scrollIntoViewIfNeeded();
        await expect(image).toBeVisible();
        const { src, loaded } = await image.evaluate(element => {
          const img = element as HTMLImageElement;
          return {
            src: decodeURIComponent(img.currentSrc || img.src),
            loaded: img.complete && img.naturalWidth > 0,
          };
        });
        expect(src, `${slot} source`).toContain('/product-screenshots/');
        expect(loaded, `${slot} loaded`).toBe(true);
      }

      // The hand-built audience table and fake browser chrome are gone.
      await expect(
        page.getByRole('table', { name: 'Audience Table' })
      ).toHaveCount(0);
    });

    test(`${viewport.name}: item grids end without an empty cell`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.goto('/launch');

      for (const section of ['Link-in-bio', 'AI that knows']) {
        const grid = page
          .getByRole('region', { name: section })
          .locator('.system-b-launch-mini-grid, .system-b-launch-feature-grid');
        await expect(grid).toBeVisible();
        const gap = await grid.evaluate(element => {
          const last = element.lastElementChild;
          return last
            ? element.getBoundingClientRect().right -
                last.getBoundingClientRect().right
            : Number.POSITIVE_INFINITY;
        });
        expect(gap, `${section} last row reaches the edge`).toBeLessThan(2);
      }
    });
  }
});
