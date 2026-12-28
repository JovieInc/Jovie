import { expect, test } from '@playwright/test';

for (const [width, agent] of [
  [1440, 'Desktop'],
  [390, 'Instagram'],
  [390, 'TikTok'],
] as const) {
  test.describe(`Scout · ${agent}`, () => {
    test.use({
      viewport: { width, height: 900 },
      colorScheme: 'dark',
      ...(width === 390
        ? {
            isMobile: true,
            hasTouch: true,
            userAgent: `Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 ${agent}`,
          }
        : {}),
    });
    test('keeps namesakes separate on the staff screen and saves a locked draft only', async ({
      page,
    }, testInfo) => {
      if (width === 390) {
        const session = await page.context().newCDPSession(page);
        await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      }
      await page.addInitScript(() =>
        window.localStorage.setItem('jovie-theme-storybook', 'dark')
      );
      await page.goto(
        '/iframe.html?id=admin-tables-leads-states--scout&viewMode=story'
      );
      await page.getByText('Scout', { exact: true }).click();
      const scout = page.getByRole('region', { name: 'Artist Scout' });
      const north = scout.getByRole('button', { name: /@cobalt-north/ });
      const south = scout.getByRole('button', { name: /@cobalt-south/ });
      await expect(north).toBeVisible();
      await expect(south).toBeVisible();
      await testInfo.attach(`scout-list-${agent}-${width}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
      await north.click();
      const draft = scout.getByRole('button', { name: 'Draft A Note' });
      await expect(draft).toBeDisabled();
      if (width === 390)
        await scout.getByRole('button', { name: 'Back To Artists' }).click();
      await south.click();
      await expect(draft).toBeEnabled();
      await expect(scout.getByText(/Dead source/)).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBeLessThanOrEqual(width);
      await testInfo.attach(`scout-detail-${agent}-${width}.png`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });
      await draft.click();
      await scout
        .getByLabel('Note for Cobalt Envelope')
        .fill('Glass Meadow has a lovely bridge.');
      await scout.getByRole('button', { name: 'Save Draft' }).click();
      await expect(
        scout.getByText(/Locked 2026-12-27 · Spending 1 · Momentum 1/)
      ).toBeVisible();
      await expect(scout.getByRole('button', { name: /Send/ })).toHaveCount(0);
    });
  });
}
