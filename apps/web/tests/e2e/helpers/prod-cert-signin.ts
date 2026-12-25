import { expect, type Page } from '@playwright/test';
import { expectOk } from '../../../../../scripts/lib/prod-cert-probes.mjs';

/** Exercise only the method chooser. Never fill or submit the email form. */
export async function checkSigninForm(page: Page, origin: string) {
  const url = new URL('/signin', origin).href;
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (!response || response.request().redirectedFrom()) {
    throw new Error('GET /signin: missing response or redirect');
  }
  expectOk(
    { response: { status: response.status() }, body: await response.text() },
    'GET /signin'
  );

  const method = page.getByRole('button', {
    name: 'Continue with email',
    exact: true,
  });
  await expect(method, 'Missing Continue with email button').toBeVisible();
  const email = page.locator('input[type="email"]:visible');
  await expect(email, 'Email already visible before click').toHaveCount(0);
  await method.click();
  await expect(email, 'Email field did not appear').toBeVisible();
  await expect(email, 'Email field is disabled').toBeEnabled();
  await expect(email, 'Email field is read-only').toBeEditable();
}
