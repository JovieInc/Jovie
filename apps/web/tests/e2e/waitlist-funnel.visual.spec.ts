import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

for (const route of ['/waitlist', '/waitlist/invite']) {
  for (const width of [390, 768, 1440]) {
    test(`${route} renders Pro claim at ${width}px @smoke`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(
        url =>
          url.pathname === '/claim' && url.searchParams.get('plan') === 'pro'
      );
      await expect(
        page.getByRole('heading', { name: 'Claim Your Artist Profile' })
      ).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);
      await testInfo.attach('pro-claim', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });
  }
}
