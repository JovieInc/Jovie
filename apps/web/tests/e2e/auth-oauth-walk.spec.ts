import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { socialWalk } from '../../lib/auth/__tests__/social-emulator';

test.use({ storageState: { cookies: [], origins: [] } });

async function blockAnalytics(
  page: import('@playwright/test').Page
): Promise<void> {
  await page.route('**/api/profile/view', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', r =>
    r.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', r => r.fulfill({ status: 200, body: '{}' }));
  await page.route('**/api/handle/check**', r =>
    r.fulfill({
      status: 200,
      body: JSON.stringify({ available: true }),
      contentType: 'application/json',
    })
  );
}

for (const path of [APP_ROUTES.SIGNIN, APP_ROUTES.SIGNUP]) {
  test(`${path} renders Better Auth within 10s`, async ({ page }) => {
    await blockAnalytics(page);
    const start = Date.now();
    await page.goto(path, { waitUntil: 'load', timeout: 60000 });
    for (const provider of ['google', 'apple']) {
      await expect(
        page.locator(`button[data-auth-provider-slot="${provider}"]`)
      ).toBeEnabled({ timeout: 10000 });
    }
    expect(Date.now() - start).toBeLessThan(10000);
    await expect(page.locator('body')).not.toContainText(
      /Unhandled Runtime Error|Error boundary/
    );
  });
  test(`${path} stays on its entry URL before consent`, async ({ page }) => {
    await blockAnalytics(page);
    await page.goto(path, { waitUntil: 'load', timeout: 60000 });
    await expect(page).toHaveURL(url => url.pathname === path, {
      timeout: 10000,
    });
  });
}

for (const provider of ['google', 'apple'] as const) {
  for (const choice of ['allow', 'link'] as const) {
    test(`Better Auth ${provider} ${choice}`, async () => {
      const result = await socialWalk(provider, choice, APP_ROUTES.SIGNIN);
      expect(result.url.pathname).toBe('/app');
      expect(result.session?.user.email).toBe(result.email);
      expect(result.users).toBe(1);
      expect(result.accounts).toBe(1);
      if (choice === 'link') {
        expect(result.existingId).toBeTruthy();
        expect(result.session?.user.id).toBe(result.existingId);
      }
    });
  }
}
