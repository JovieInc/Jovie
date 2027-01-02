import { expect, type Page, test } from '@playwright/test';

export function publicFooterClearance() {
  const expandedToolbar = { screenshotHeight: 310, top: 158, scale: 2 };
  const toolbarClearance =
    (expandedToolbar.screenshotHeight - expandedToolbar.top) /
    expandedToolbar.scale;

  test.use({
    colorScheme: 'dark',
    hasTouch: true,
    isMobile: true,
    storageState: { cookies: [], origins: [] },
  });

  async function expectLegalLinksClear(page: Page) {
    const links = page
      .getByRole('navigation', { name: 'Legal' })
      .getByRole('link');
    await expect(links).toHaveCount(3);
    await expect
      .poll(() =>
        links.evaluateAll(elements =>
          Math.min(
            ...elements.map(element => {
              const rect = element.getBoundingClientRect();
              return rect.height && rect.top >= 0
                ? innerHeight - rect.bottom
                : 0;
            })
          )
        )
      )
      .toBeGreaterThanOrEqual(toolbarClearance);
  }

  for (const [width, height] of [
    [390, 844],
    [820, 1180],
    [1180, 820],
    [374, 820],
  ]) {
    test(`public footer clears expanded Safari chrome at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/about');
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'instant',
        });
      });
      await expectLegalLinksClear(page);
      await page.reload();
      await expectLegalLinksClear(page);
      await page.goto('/legal/privacy');
      await page.goBack();
      await expectLegalLinksClear(page);
    });
  }
}
