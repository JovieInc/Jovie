import { expect, test } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: 'reduce',
  video: 'off',
});

// SMART_LINK_MVP defaults off. These routes must reject before any store read
// and paint the shared not-found surface for both the reader and claim path.
const gatedPaths = ['/l/abcd2345', '/l/abcd2345/claim', '/l/not-a-code'];

for (const width of [390, 1440]) {
  test.describe(`jovie link gated rejection at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const path of gatedPaths) {
      test(`${path} returns a readable 404`, async ({ page }, testInfo) => {
        const response = await page.goto(path, {
          waitUntil: 'domcontentloaded',
        });

        expect(response?.status()).toBe(404);
        expect(new URL(page.url()).pathname).toBe(path);
        const rejection = page.getByTestId('not-found');
        await expect(rejection).toBeVisible();
        await expect(
          rejection.getByRole('heading', {
            level: 1,
            name: "We can't find that page.",
          })
        ).toBeVisible();
        await expect(
          rejection.getByRole('link', { name: 'Go home', exact: true })
        ).toHaveAttribute('href', '/');

        const layout = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          content: document.documentElement.scrollWidth,
        }));
        expect(layout.content).toBeLessThanOrEqual(layout.viewport + 1);

        const slug = path.replaceAll('/', '_').replace(/^_/, '');
        const capture = testInfo.outputPath(
          `jovie-link-404-${slug}-${width}.png`
        );
        await page.screenshot({ path: capture, fullPage: true });
        await testInfo.attach(`jovie-link-404-${slug}-${width}`, {
          path: capture,
          contentType: 'image/png',
        });
      });
    }
  });
}
