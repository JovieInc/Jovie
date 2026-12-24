import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { openAuthEmailStep } from '../helpers/auth-email-step';

test.use({ storageState: { cookies: [], origins: [] } });

for (const route of [APP_ROUTES.SIGNIN, APP_ROUTES.SIGNUP]) {
  for (const width of [320, 1440]) {
    test(`${route} keeps the email action in place through validation at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route('**/api/auth/**', request =>
        request.request().method() === 'POST'
          ? request.abort()
          : request.continue()
      );
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      const form = page.locator('[data-auth-shell-hydrated="true"]');
      await openAuthEmailStep(form);
      const email = form.getByRole('textbox', { name: 'Email' });
      const submit = form.getByRole('button', { name: 'Send sign-in code' });
      const message = form.locator('#auth-email-error');

      await expect(email).toBeEditable();
      await page.evaluate(() => document.fonts.ready);
      await email.fill('name@host');
      await expect(submit).toBeEnabled();
      const position = () =>
        submit.evaluate(el => el.getBoundingClientRect().y);
      const initialY = await position();

      await submit.click();
      await expect(message).toBeVisible();
      await expect(position()).resolves.toBeCloseTo(initialY, 0);

      await email.fill('artist@example.com');
      await expect(message).toBeHidden();
      await expect(position()).resolves.toBeCloseTo(initialY, 0);
    });
  }
}

test('Identity uses the shared Apple control and recovers in place at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.route('**/api/auth/sign-in/social', route => route.abort());
  await page.goto('/identity', { waitUntil: 'domcontentloaded' });

  const main = page.getByRole('main');
  await expect(page.locator('main')).toHaveCount(1);
  const apple = main.getByRole('button', { name: 'Continue with Apple' });
  await expect(apple).toHaveAttribute('data-auth-provider-slot', 'apple');
  await expect(apple).toBeInViewport();

  for (let attempt = 0; attempt < 2; attempt++) {
    const request = page.waitForRequest('**/api/auth/sign-in/social');
    await apple.click();
    expect((await request).method()).toBe('POST');
    await expect(main.getByRole('alert')).toContainText('Try again.');
    await expect(apple).toBeEnabled();
    await expect(apple).toBeInViewport();
  }
});
