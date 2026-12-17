import { expect, test } from '@playwright/test';
import { configureShellNavigation } from './utils/shell-navigation';

configureShellNavigation();

test.use({ colorScheme: 'dark' });

for (const width of [1440, 1024, 390]) {
  test(`What's New fits the sidebar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      '/iframe.html?id=shell-sidebardockcards--two-line-editorial-copy&viewMode=story'
    );
    const card = page.getByRole('region', { name: "What's New" });
    await expect(card).toBeVisible();
    const link = card.getByRole('link');
    await expect(link).toHaveAttribute('href', '/changelog');
    const deck = card.getByText(/When signups are open/);
    if (width === 390) {
      await expect(deck).toHaveCount(0);
      await expect(link).toContainText('Start from an old waitlist link');
    } else {
      await expect(deck).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const bounds = await deck.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return {
          bottom: element.getBoundingClientRect().bottom,
          lineBottoms: Array.from(range.getClientRects(), rect => rect.bottom),
        };
      });
      expect(bounds.lineBottoms).toHaveLength(2);
      for (const bottom of bounds.lineBottoms) {
        expect(bottom).toBeLessThanOrEqual(bounds.bottom);
      }
    }
  });
}
