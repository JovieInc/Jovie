import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { ARTIST_VISIBILITY_OFFER, toCents } from '@/lib/config/plan-prices';
import { ensureSignedInUser, setTestAuthBypassSession } from '../helpers/auth';
import { checkoutOrigin } from './helpers/hosted-checkout-emulator';
import { interceptTrackingRoutes } from './helpers/stripe-helpers';

interface CheckoutAttempt {
  readonly status: number;
  readonly url: string | null;
  readonly body: string;
}

async function refreshBetterAuthSessionForApi(page: Page): Promise<boolean> {
  await page.goto(APP_ROUTES.CHAT, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });

  if (/\/sign-?in/.test(page.url())) {
    return false;
  }

  const sessionRes = await page.request
    .get('/api/auth/get-session', { failOnStatusCode: false })
    .catch(() => null);
  return Boolean(sessionRes?.ok());
}

async function createCheckoutSessionFromBrowser(
  page: Page,
  priceId: string
): Promise<CheckoutAttempt> {
  return page.evaluate(async targetPriceId => {
    const response = await fetch('/api/stripe/checkout', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ priceId: targetPriceId }),
    });
    const body = await response.text();
    if (!response.ok) {
      return { status: response.status, url: null, body };
    }

    const json = JSON.parse(body) as { url?: string };
    return { status: response.status, url: json.url ?? null, body };
  }, priceId);
}

/* ------------------------------------------------------------------ */
/*  Test suite                                                          */
/* ------------------------------------------------------------------ */

test.describe('Billing Checkout: Stripe checkout session creation', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await interceptTrackingRoutes(page);
  });

  test('creates a Stripe checkout session for the Pro monthly plan', async ({
    page,
  }) => {
    test.setTimeout(180_000);

    const origin = checkoutOrigin();
    if (origin) {
      await setTestAuthBypassSession(page, 'creator');
      await page.goto('/billing', { waitUntil: 'domcontentloaded' });
    } else {
      await ensureSignedInUser(page);
    }
    const expectedOrigin = origin ?? 'https://checkout.stripe.com';

    // Get available pricing. Local Next can restart under memory pressure,
    // so retry request-level ECONNRESET failures.
    let pricingJson: {
      pricingOptions?: Array<{
        priceId?: string;
        description?: string;
        amount?: number;
        currency?: string;
        interval?: string;
      }>;
      options?: Array<{
        priceId?: string;
        description?: string;
        amount?: number;
        currency?: string;
        interval?: string;
      }>;
    } | null = null;

    await expect
      .poll(
        async () => {
          try {
            const pricingResponse = await page.request.get(
              '/api/stripe/pricing-options',
              { timeout: 60_000 }
            );
            if (!pricingResponse.ok()) {
              return `http-${pricingResponse.status()}`;
            }

            pricingJson = (await pricingResponse.json()) as NonNullable<
              typeof pricingJson
            >;
            return 'ready';
          } catch {
            return 'request-error';
          }
        },
        { timeout: 180_000, intervals: [2_000, 5_000, 10_000] }
      )
      .toBe('ready');

    const allOptions =
      pricingJson!.pricingOptions ?? pricingJson!.options ?? [];

    // Find the primary paid Pro monthly plan specifically.
    const proMonthlyOption = allOptions.find(
      o =>
        o.description === ARTIST_VISIBILITY_OFFER.pro.displayName &&
        o.amount === toCents(ARTIST_VISIBILITY_OFFER.pro.monthlyUsd) &&
        o.currency === ARTIST_VISIBILITY_OFFER.pro.currency &&
        o.interval === ARTIST_VISIBILITY_OFFER.pro.interval &&
        o.priceId
    );
    expect(
      proMonthlyOption,
      'Pro monthly pricing option not returned — billing misconfigured'
    ).toBeTruthy();

    const proMonthlyPriceId = proMonthlyOption!.priceId!;
    expect(
      proMonthlyOption!.amount,
      `Jovie Pro monthly price should be $${ARTIST_VISIBILITY_OFFER.pro.monthlyUsd}/mo (${toCents(ARTIST_VISIBILITY_OFFER.pro.monthlyUsd)} cents)`
    ).toBe(toCents(ARTIST_VISIBILITY_OFFER.pro.monthlyUsd));

    // Create checkout session with Pro monthly price
    let checkoutUrl: string | null = null;
    await expect
      .poll(
        async () => {
          try {
            let checkoutAttempt = await createCheckoutSessionFromBrowser(
              page,
              proMonthlyPriceId
            );

            if (checkoutAttempt.status === 401) {
              const refreshed = await refreshBetterAuthSessionForApi(page);
              if (!refreshed) return 'http-401';
              checkoutAttempt = await createCheckoutSessionFromBrowser(
                page,
                proMonthlyPriceId
              );
            }

            if (checkoutAttempt.status < 200 || checkoutAttempt.status >= 300) {
              return `http-${checkoutAttempt.status}`;
            }

            checkoutUrl = checkoutAttempt.url;
            return checkoutUrl ? new URL(checkoutUrl).origin : 'missing-url';
          } catch {
            return 'request-error';
          }
        },
        { timeout: 180_000, intervals: [2_000, 5_000, 10_000] }
      )
      .toBe(expectedOrigin);
    expect(checkoutUrl).toBeTruthy();
  });
});
