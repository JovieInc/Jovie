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

test.describe('blog index on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('opens a later post while the cookie card is still open', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setExtraHTTPHeaders({ 'x-vercel-ip-country': 'DE' });
    await installPublicRouteMocks(page);
    await page.goto('/blog');
    const card = page.getByTestId('cookie-banner');
    await expect(card).toBeVisible({ timeout: 30_000 });

    const post = page
      .locator('main a[href^="/blog/"]')
      .filter({ has: page.locator('img') })
      .nth(1);
    const href = await post.getAttribute('href');
    await page.mouse.move(195, 300);
    await expect(async () => {
      const [postBox, cardBox] = await Promise.all([
        post.locator('img').boundingBox(),
        card.boundingBox(),
      ]);
      if (!postBox || !cardBox) throw new Error('The post or card is missing');
      if (postBox.y + postBox.height > cardBox.y) await page.mouse.wheel(0, 80);
      expect(postBox.y).toBeGreaterThanOrEqual(0);
      expect(postBox.y + postBox.height).toBeLessThanOrEqual(cardBox.y);
    }).toPass({ timeout: 15_000 });

    await expect(card).toBeVisible();
    const box = await post.locator('img').boundingBox();
    if (!box) throw new Error('The post is missing');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 60_000 });
  });
});
