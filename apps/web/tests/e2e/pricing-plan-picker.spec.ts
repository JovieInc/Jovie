import type { Locator } from '@playwright/test';
import { PRO_NAME } from './helpers/pro-offer';
import { expect, test } from './setup';
import { waitForHydration } from './utils/smoke-test-utils';

test.use({
  colorScheme: 'dark',
  storageState: { cookies: [], origins: [] },
});

async function expectHeaderTextContrast(text: Locator) {
  await expect(text).toBeVisible();
  const ratio = await text.evaluate(element => {
    const backgrounds: string[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      backgrounds.unshift(getComputedStyle(node).backgroundColor);
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not measure comparison header paint');

    const paint = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const luminance = () =>
      [...context.getImageData(0, 0, 1, 1).data]
        .slice(0, 3)
        .map(channel => channel / 255)
        .map(value =>
          value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        )
        .reduce(
          (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
          0
        );

    paint('#fff');
    for (const color of backgrounds) paint(color);
    const background = luminance();
    paint(getComputedStyle(element).color);
    const foreground = luminance();
    return (
      (Math.max(foreground, background) + 0.05) /
      (Math.min(foreground, background) + 0.05)
    );
  });
  expect(
    ratio,
    `${await text.textContent()} WCAG AA contrast`
  ).toBeGreaterThanOrEqual(4.5);
}

test('preserves mobile plan contrast and 44px targets for both signup paths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const offer = page.getByTestId('marketing-pricing-plan-pro');
  await expectHeaderTextContrast(offer.getByText(PRO_NAME, { exact: true }));
  await expectHeaderTextContrast(offer.getByText('a month', { exact: true }));
  for (const name of ['Start Free', 'Get Pro today']) {
    const link = offer.getByRole('link', { name });
    await link.focus();
    await expect(link).toBeFocused();
    const box = await link.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
});
