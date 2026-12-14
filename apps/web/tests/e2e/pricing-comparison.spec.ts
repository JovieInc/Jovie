import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({
  colorScheme: 'dark',
  storageState: { cookies: [], origins: [] },
});

test('keeps the comparison heading and table together on the pricing spine', async ({
  page,
}) => {
  await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);

  const comparison = page.getByRole('region', { name: 'Compare All Features' });
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
    [3440, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await expect(comparison.getByRole('heading', { level: 2 })).toBeVisible();
    await expect(comparison.getByRole('table')).toBeVisible();

    const position = await comparison.evaluate(region => {
      const title = region.querySelector('h2');
      const chart = region.querySelector('.system-b-pricing-chart');
      const spine = document.querySelector(
        '[data-testid="marketing-section-pricing"] .public-container'
      );
      if (!title || !chart || !spine) {
        throw new Error('Pricing comparison landmarks are missing');
      }
      const titleBox = title.getBoundingClientRect();
      const chartBox = chart.getBoundingClientRect();
      const spineBox = spine.getBoundingClientRect();
      return {
        titleGap: chartBox.top - titleBox.bottom,
        headingLeft: Math.abs(titleBox.left - spineBox.left),
        chartLeft: Math.abs(chartBox.left - spineBox.left),
        chartRight: Math.abs(chartBox.right - spineBox.right),
      };
    });
    expect(position.titleGap).toBeLessThanOrEqual(64);
    expect(position.headingLeft).toBeLessThanOrEqual(1);
    expect(position.chartLeft).toBeLessThanOrEqual(1);
    expect(position.chartRight).toBeLessThanOrEqual(1);
  }
});
