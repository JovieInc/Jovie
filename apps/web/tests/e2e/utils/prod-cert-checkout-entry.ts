import { expect, type Page } from '@playwright/test';
import { checkoutStartLabel } from '@/app/onboarding/checkout/checkout-copy';
import { APP_ROUTES } from '@/constants/routes';
import { cadencePhrase } from '@/lib/billing/offer/claims';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import { assertExactNavigationUrl } from '../../helpers/vercel-preview';
import { SMOKE_TIMEOUTS, waitForHydration } from './smoke-test-utils';

/**
 * Shared production-certification assertion for `/onboarding/checkout` entry
 * (used by both the returning-creator canary `checkout-entry-renders` and the
 * fresh synthetic OTP user `fresh-user-checkout-entry`).
 *
 * Uses `source=intent&plan=pro&interval=month` so organic-offer once-per-artist
 * and live-profile gates do not redirect away, asserts landing on the exact
 * registered `/onboarding/checkout` screen, verifies the registry-derived plan
 * name heading, the monthly price with its monthly wording, and an enabled
 * start button carrying that price, all from the values the page renders with
 * (OnboardingCheckoutClient's unit test checks the same), without error copy,
 * and stops before creating a Stripe Checkout session.
 */
export async function assertProdCertCheckoutEntry(
  page: Page,
  expectedOrigin: string
): Promise<void> {
  await page.goto(
    `${expectedOrigin}/onboarding/checkout?source=intent&plan=pro&interval=month`,
    {
      waitUntil: 'domcontentloaded',
      timeout: SMOKE_TIMEOUTS.NAVIGATION,
    }
  );
  assertExactNavigationUrl(
    page.url(),
    expectedOrigin,
    'Onboarding checkout navigation'
  );
  expect(
    new URL(page.url()).pathname,
    'the checkout cert must land on the registered /onboarding/checkout screen'
  ).toBe(APP_ROUTES.ONBOARDING_CHECKOUT);
  await waitForHydration(page);

  const planDisplayName = getPlanDisplayName('pro');
  await expect(
    page.getByRole('heading', { level: 1, name: planDisplayName, exact: true })
  ).toBeVisible({ timeout: SMOKE_TIMEOUTS.VISIBILITY });

  const price = page.getByTestId('onboarding-checkout-price');
  await expect(price).toHaveText(/^\$\d[\d,]*(\.\d{2})?$/, {
    timeout: SMOKE_TIMEOUTS.VISIBILITY,
  });
  await expect(page.getByTestId('onboarding-checkout-cadence')).toHaveText(
    cadencePhrase('month')
  );

  const startButton = page.getByTestId('onboarding-checkout-start');
  await expect(startButton).toBeVisible({
    timeout: SMOKE_TIMEOUTS.VISIBILITY,
  });
  await expect(startButton).toBeEnabled();
  await expect(startButton).toHaveAccessibleName(
    checkoutStartLabel((await price.textContent()) ?? '')
  );

  const checkoutText = (
    await page.locator('main').first().innerText()
  ).toLowerCase();
  expect(checkoutText).not.toMatch(/application error|something went wrong/);
}
