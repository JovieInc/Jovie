import { expect, type Page, test } from '@playwright/test';

export function publicFooterClearance() {
  test.use({
    colorScheme: 'dark',
    hasTouch: true,
    isMobile: true,
    storageState: { cookies: [], origins: [] },
  });

  async function expectLegalLinksClear(page: Page, expectedGap: number) {
    const links = page
      .getByRole('navigation', { name: 'Legal' })
      .getByRole('link');
    await expect(links).toHaveCount(3);
    await expect
      .poll(async () => {
        const gap = await links.evaluateAll(elements =>
          Math.min(
            ...elements.map(element => {
              const rect = element.getBoundingClientRect();
              return rect.height >= 44 && rect.top >= 0
                ? (window.visualViewport?.height ?? innerHeight) - rect.bottom
                : 0;
            })
          )
        );
        return Math.abs(gap - expectedGap);
      })
      .toBeLessThan(1);
  }

  for (const [width, height, expectedGap] of [
    [390, 844, 40],
    [844, 390, 40],
    [820, 1180, 40],
    [1180, 820, 47.2],
  ]) {
    test.describe(`full screen ${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      test('preserves public footer spacing', async ({ page }) => {
        await checkRestoredFooter(page, 0, expectedGap);
      });
    });
  }

  test.describe('narrow iPad window with expanded controls', () => {
    test.use({
      viewport: { width: 375, height: 792 },
      contextOptions: { screen: { width: 820, height: 1180 } },
    });

    for (const [remainingScroll, visibleGap] of [
      [92, 36],
      [99, 29],
      [0, 128],
    ]) {
      test(`keeps tap edges clear with ${remainingScroll}px left to scroll`, async ({
        page,
      }) => {
        await checkRestoredFooter(page, remainingScroll, visibleGap);
      });
    }
  });

  async function checkRestoredFooter(
    page: Page,
    remainingScroll: number,
    expectedGap: number
  ) {
    await page.goto('/about');
    await page.evaluate(async remaining => {
      await document.fonts.ready;
      const root = document.documentElement;
      window.scrollTo({
        top: root.scrollHeight - root.clientHeight - remaining,
        behavior: 'instant',
      });
    }, remainingScroll);
    await expectLegalLinksClear(page, expectedGap);
    await page.reload();
    await expectLegalLinksClear(page, expectedGap);
    await page.goto('/legal/privacy');
    await page.goBack();
    await expectLegalLinksClear(page, expectedGap);
  }
}
