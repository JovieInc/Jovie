import { expect, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { cadencePhrase } from '@/lib/billing/offer/claims';
import { paywall } from '@/lib/billing/offer/paywall';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import { assertExactNavigationUrl } from '../../helpers/vercel-preview';
import { proAmountForSignupDay, readSignupDay } from '../helpers/signup-price';
import { SMOKE_TIMEOUTS, waitForHydration } from './smoke-test-utils';

/**
 * Shared production-certification assertion for `/onboarding/checkout` entry
 * (used by both the returning-creator canary `checkout-entry-renders` and the
 * fresh synthetic OTP user `fresh-user-checkout-entry`).
 *
 * Uses `source=intent&plan=pro&interval=month` so organic-offer once-per-artist
 * and live-profile gates do not redirect away, asserts landing on the exact
 * registered `/onboarding/checkout` screen, verifies the registry-derived plan
 * name, the monthly price with its monthly wording, and an enabled
 * start button carrying that price, all from the values the page renders with
 * (OnboardingCheckoutClient's unit test checks the same), without error copy,
 * and stops before creating a Stripe Checkout session.
 *
 * Artists keep the price of the day they signed up, so the expected amount
 * comes from `accountEmail`'s own signup day: the returning creator joined
 * before Pro cost $20, a fresh user pays today's price.
 */
export async function assertProdCertCheckoutEntry(
  page: Page,
  expectedOrigin: string,
  accountEmail: string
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
  const signupDay = await readSignupDay(accountEmail.trim().toLowerCase());
  const amount = proAmountForSignupDay(signupDay);
  console.log(`[signup-price] signed up ${signupDay}, expects ${amount}`);
  // Main probes the previous build during promotion. Check both complete
  // layouts, including the plan, amount, cadence and enabled checkout CTA.
  const previousPlan = page.getByTestId('onboarding-checkout-plan');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible({ timeout: SMOKE_TIMEOUTS.VISIBILITY });
  const isPreviousLayout = (await previousPlan.count()) > 0;
  if (isPreviousLayout) {
    await expect(previousPlan).toBeVisible();
    await expect(previousPlan).toHaveText(planDisplayName);
    await expect(heading).toHaveAccessibleName(
      `${amount} ${cadencePhrase('month')}`
    );
  } else {
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: planDisplayName,
        exact: true,
      })
    ).toBeVisible({ timeout: SMOKE_TIMEOUTS.VISIBILITY });
  }

  const price = page.getByTestId('onboarding-checkout-price');
  await expect(price).toHaveText(amount);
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
    isPreviousLayout ? `Start for ${amount}` : paywall.button
  );

  const checkoutText = (
    await page.locator('main').first().innerText()
  ).toLowerCase();
  expect(checkoutText).not.toMatch(/application error|something went wrong/);
}
