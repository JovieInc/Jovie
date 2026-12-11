import { expect, test } from '@playwright/test';
import {
  CHAT_COMPOSER_INPUT_ARIA_LABEL,
  CHAT_COMPOSER_SEND_ARIA_LABEL,
} from '@/components/jovie/chat-composer-copy';
import { ONBOARDING_ENTRY_TITLE } from '@/lib/onboarding/empty-state';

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

    const group = page.getByRole('region', { name: ONBOARDING_ENTRY_TITLE });
    const heading = group.getByRole('heading', { level: 1 });
    const input = group.getByRole('textbox', {
      name: CHAT_COMPOSER_INPUT_ARIA_LABEL,
    });
    const send = group.getByRole('button', {
      name: CHAT_COMPOSER_SEND_ARIA_LABEL,
    });
    const starters = group.getByTestId('onboarding-starter-suggestion');

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect(starters).toHaveCount(4);
    for (const starter of await starters.all()) {
      await expect(starter).toBeInViewport({ ratio: 1 });
    }
    await expect(
      page.getByTestId('onboarding-start-step-find')
    ).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('onboarding-start-step-panel')).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);

    await input.fill('Local demo artist');
    await expect(input).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(send).toBeFocused();
    await expect(send).toBeInViewport({ ratio: 1 });
    await send.click({ trial: true });
    await page.keyboard.press('Tab');
    await expect(starters.first()).toBeFocused();
  });
}
