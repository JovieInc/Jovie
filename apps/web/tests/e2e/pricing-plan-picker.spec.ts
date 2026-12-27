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

test('opens the mobile comparison picker and preserves AA plan labels in dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const picker = page.getByRole('combobox', { name: 'Select Plan To Compare' });
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
  await expect(picker.locator('svg')).toBeVisible();
  await picker.scrollIntoViewIfNeeded();
  const fullTouchTarget = await picker.evaluate(trigger => {
    const bounds = trigger.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    return [-21.5, 21.5].every(dx =>
      [-21.5, 21.5].every(dy =>
        trigger.contains(document.elementFromPoint(x + dx, y + dy))
      )
    );
  });
  expect(fullTouchTarget, 'the picker has a 44×44 CSS px hit target').toBe(
    true
  );

  const comparison = page.getByRole('region', { name: 'Compare all features' });
  const selectedHeader = comparison.getByRole('columnheader', {
    name: new RegExp(PRO_NAME),
  });
  await expectHeaderTextContrast(selectedHeader.getByText(PRO_NAME));
  await expectHeaderTextContrast(selectedHeader.getByText('/mo'));

  await picker.press('Enter');
  const menu = page.getByRole('listbox');
  const freeOption = menu.getByRole('option', { name: 'Free - $0' });
  await freeOption.click({ trial: true });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(picker).toBeFocused();
  await expect(selectedHeader).toBeVisible();

  await picker.press('Enter');
  await expect(menu.getByRole('option', { selected: true })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(freeOption).toBeFocused();
  await freeOption.press('Enter');
  await expect(picker).toBeFocused();
  const freeHeader = comparison.getByRole('columnheader', { name: /Free/ });
  await expectHeaderTextContrast(freeHeader.getByText('Free'));

  for (const width of [1440, 3440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(picker).toHaveCount(0);
    await expectHeaderTextContrast(selectedHeader.getByText(PRO_NAME));
    await expectHeaderTextContrast(selectedHeader.getByText('/mo'));
  }
});
