import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1440]) {
  for (const theme of ['light', 'dark']) {
    test(`homepage skip link clears the header at ${width}px with a ${theme} preference`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(preference => {
        window.localStorage.setItem('jovie-theme', preference);
      }, theme);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const supportsThemeSwitching = await page
        .locator('#jovie-theme-route-policy')
        .evaluate(policy =>
          JSON.parse(policy.textContent ?? '').exact.includes('/')
        );
      const resolvedTheme = supportsThemeSwitching ? theme : 'dark';
      const root = page.locator('html');
      await expect(root).toHaveClass(new RegExp(`\\b${resolvedTheme}\\b`));

      const skipLink = page.getByRole('link', { name: 'Skip to content' });
      const main = page.getByRole('main');
      await page.keyboard.press('Tab');
      await expect(skipLink).toBeFocused();
      await page.evaluate(() => document.fonts.ready);

      const stacking = await skipLink.evaluate(link => {
        const { left, top, width, height } = link.getBoundingClientRect();
        const header = document.querySelector('[data-testid="header-nav"]');
        const points = [
          [left + width / 2, top + height / 2],
          [left + 2, top + height / 2],
          [left + width - 2, top + height / 2],
          [left + width / 2, top + 2],
          [left + width / 2, top + height - 2],
        ];
        return {
          linkZIndex: getComputedStyle(link).zIndex,
          headerZIndex: header && getComputedStyle(header).zIndex,
          width,
          height,
          hits: points.map(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return {
              belongsToLink: link.contains(hit),
              element: hit?.tagName,
              testId: hit?.getAttribute('data-testid'),
            };
          }),
        };
      });
      await testInfo.attach('focused-skip-link', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      await testInfo.attach('skip-link-stacking', {
        body: JSON.stringify(stacking, null, 2),
        contentType: 'application/json',
      });
      expect(stacking.width).toBeGreaterThan(1);
      expect(stacking.height).toBeGreaterThan(1);
      expect(stacking.hits.map(hit => hit.belongsToLink)).toEqual([
        true,
        true,
        true,
        true,
        true,
      ]);

      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(main.locator(':focus')).toHaveCount(1);
    });
  }
}
