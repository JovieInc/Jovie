import { expect, test } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: 'reduce',
  video: 'off',
});

const MISSING = '/demo/showcase/no-such-surface';

for (const width of [390, 1440]) {
  test.describe(`demo routes at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    // A Suspense above the page used to send HTTP 200 before notFound() ran.
    test('a missing surface answers 404 inside the public frame', async ({
      page,
    }, testInfo) => {
      const response = await page.goto(MISSING, {
        waitUntil: 'domcontentloaded',
      });

      expect(response?.status()).toBe(404);
      await expect(
        page.getByTestId('not-found').getByRole('heading', {
          level: 1,
          name: "We can't find that page.",
        })
      ).toBeVisible();
      // The root 404 loads its header and footer as a split chunk (JOV-7815).
      await expect(page.getByTestId('header-nav')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();

      const capture = testInfo.outputPath(`demo-missing-${width}.png`);
      await page.screenshot({ path: capture, fullPage: true });
      await testInfo.attach(`demo-missing-${width}`, {
        path: capture,
        contentType: 'image/png',
      });
    });

    for (const path of ['/demo/audience', '/demo/showcase/public-profile']) {
      test(`${path} still paints its content`, async ({ page }) => {
        const response = await page.goto(path, {
          waitUntil: 'domcontentloaded',
        });

        expect(response?.status()).toBe(200);
        await expect(page.getByTestId('not-found')).toHaveCount(0);
        await expect
          .poll(
            async () => (await page.locator('body').innerText()).trim().length
          )
          .toBeGreaterThan(40);
      });
    }
  });
}
