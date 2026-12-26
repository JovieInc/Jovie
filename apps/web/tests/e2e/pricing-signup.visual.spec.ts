import { expect, test } from '@playwright/test';
import { enterProSignup } from './helpers/pricing-signup';

test.use({ storageState: { cookies: [], origins: [] } });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`pricing carries the plan into signed-out signup at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
    await page
      .getByTestId('marketing-pricing-plan-pro')
      .scrollIntoViewIfNeeded();
    await testInfo.attach('pricing', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    await enterProSignup(page);
    await expect
      .poll(
        async () =>
          (await page.context().cookies()).find(
            cookie => cookie.name === 'jovie_plan_intent'
          )?.value
      )
      .toBe('pro');
    await testInfo.attach('signup', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });
}
