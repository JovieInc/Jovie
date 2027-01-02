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
        const { legalGap, lastGap, stacked } = await links.evaluateAll(
          elements => {
            const height = window.visualViewport?.height ?? innerHeight;
            const legalGap = Math.min(
              ...elements.map(element => {
                const rect = element.getBoundingClientRect();
                return rect.height >= 44 && rect.top >= 0
                  ? height - rect.bottom
                  : 0;
              })
            );
            const controls = document
              .querySelector('[data-testid="marketing-footer-controls"]')
              ?.getBoundingClientRect();
            const stacked = Boolean(controls?.height && innerWidth <= 640);
            const lastGap = controls?.height
              ? Math.min(legalGap, height - controls.bottom)
              : legalGap;
            return { legalGap, lastGap, stacked };
          }
        );
        const expectedLegalGap = expectedGap + (stacked ? 44 + 24 : 0);
        return Math.max(
          Math.abs(lastGap - expectedGap),
          Math.abs(legalGap - expectedLegalGap)
        );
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

    for (const route of ['/', '/pricing']) {
      test(`keeps the final footer row clear on ${route}`, async ({ page }) => {
        await page.goto(route);
        await scrollToFooter(page, 0);
        await expectLegalLinksClear(page, 128);
      });
    }

    test('keeps Pricing clear after homepage navigation', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page
        .getByRole('navigation', { name: 'Mobile Navigation' })
        .getByRole('link', { name: 'Pricing', exact: true })
        .click();
      await page.waitForURL('**/pricing');
      await expect(page.locator('.mf-pricing-story')).toBeVisible();
      await scrollToFooter(page, 0);
      await expectLegalLinksClear(page, 128);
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

  async function scrollToFooter(page: Page, remainingScroll: number) {
    await expect(page.getByTestId('marketing-footer')).toBeVisible();
    await page.evaluate(async remaining => {
      await document.fonts.ready;
      const root = document.documentElement;
      window.scrollTo({
        top: root.scrollHeight - root.clientHeight - remaining,
        behavior: 'instant',
      });
    }, remainingScroll);
  }

  async function checkRestoredFooter(
    page: Page,
    remainingScroll: number,
    expectedGap: number
  ) {
    await page.goto('/about');
    await scrollToFooter(page, remainingScroll);
    await expectLegalLinksClear(page, expectedGap);
    await page.reload();
    await expectLegalLinksClear(page, expectedGap);
    await page.goto('/legal/privacy');
    await page.goBack();
    await expectLegalLinksClear(page, expectedGap);
  }
}
