import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

test.use({ storageState: { cookies: [], origins: [] } });

// JOV-8341: exercise the composed route and native browser focus behavior.
// No auth mutation, test-auth bypass, or email delivery is needed.
for (const route of ['/signup', '/signin']) {
  for (const width of [390, 768, 1440]) {
    test(`${route} has one main landmark and a working keyboard skip at ${width}px @smoke`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(
        page.getByRole('button', { name: 'Send sign-in code' })
      ).toBeEnabled();

      await expect(page.getByRole('main')).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('link', { name: 'Skip to form' })
      ).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#auth-form')).toBeFocused();
      // Pen oaz9c: the column opens on its heading (no O-mark link) and
      // lists Google before Apple.
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('button', { name: 'Continue with Google' })
      ).toBeFocused();

      // Repeated activation must work when the URL already has the fragment.
      await page.getByRole('link', { name: 'Skip to form' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#auth-form')).toBeFocused();
    });
  }
}

for (const route of [APP_ROUTES.WAITLIST, '/error/user-creation-failed']) {
  for (const width of [390, 768, 1440]) {
    test(`standalone ${route} retains a main landmark and keyboard skip at ${width}px @smoke`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      if (
        route === APP_ROUTES.WAITLIST &&
        new URL(page.url()).pathname === APP_ROUTES.START
      ) {
        await expect(page.getByRole('main')).toHaveCount(1);
        await expect(
          page.getByRole('textbox', { name: /chat message input/i })
        ).toBeEditable();
        return;
      }
      await expect(page).toHaveURL(url => url.pathname === route);
      await expect(page.locator('#auth-form')).toBeVisible();
      await expect(page.getByRole('main')).toHaveCount(1);
      await page.getByRole('link', { name: 'Skip to form' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#auth-form')).toBeFocused();
    });
  }
}

for (const width of [390, 768, 1440]) {
  test(`tokenless waitlist invite reaches claim with one main landmark at ${width}px @smoke`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/waitlist/invite', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(
      url => url.pathname === '/claim' && url.searchParams.get('plan') === 'pro'
    );
    await expect(
      page.getByRole('heading', { name: 'Claim Your Artist Profile' })
    ).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
  });
}
