import { expect, test } from './setup';
import { installPublicRouteMocks } from './utils/public-surface-helpers';
import {
  installLayoutShiftObserver,
  measureLayoutShift,
} from './utils/route-dom-layout-shift';

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 3440, height: 1440 },
  colorScheme: 'dark',
  reducedMotion: 'reduce',
});

test('blog article stays within the CLS budget from initial paint', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await installLayoutShiftObserver(page);
  await installPublicRouteMocks(page);
  const response = await page.goto('/blog/the-friday-problem');
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole('heading', { level: 1, name: 'The Friday Problem' })
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const finding = await measureLayoutShift(page);
  expect(finding, finding?.message).toBeNull();
});
