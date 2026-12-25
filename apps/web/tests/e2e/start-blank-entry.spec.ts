import { expect, test } from '@playwright/test';

test.use({
  colorScheme: 'dark',
  reducedMotion: 'reduce',
  storageState: { cookies: [], origins: [] },
});

for (const { width, height, zoom } of [
  { width: 390, height: 844, zoom: false },
  { width: 1440, height: 900, zoom: false },
  { width: 2560, height: 1440, zoom: false },
  { width: 390, height: 844, zoom: true },
]) {
  test(`blank /start groups the first action at ${width}x${height}${zoom ? ' with text scaling' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/start');
    if (zoom) {
      await page.addStyleTag({
        content: 'html { font-size: 200% !important; }',
      });
    }

    const step = page.getByTestId('onboarding-who-step');
    const heading = step.getByRole('heading', { level: 1 });
    const input = step.getByRole('combobox', { name: 'Who are you?' });
    const scratch = step.getByRole('button', {
      name: 'Not listed? Start from scratch',
    });

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(heading).toHaveText('Who are you?');
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(scratch).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);

    await input.focus();
    await expect(input).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(scratch).toBeFocused();
    await scratch.click({ trial: true });
  });
}
