import { expect, test } from '@playwright/test';
import { STRIPE_PRICE_ENV_KEYS } from '@/lib/stripe/price-id-mapping';
import { checkoutOrigin } from './helpers/hosted-checkout-emulator';
import { getRequiredStripeTestContext } from './helpers/stripe-helpers';

if (process.env.CLAIM_DOGFOOD === '1' || checkoutOrigin()) {
  test('checkout/price-ids-resolve', async () => {
    // This validates the test key, account and Artist Visibility price.
    const { stripeClient, priceId: verifiedPriceId } =
      await getRequiredStripeTestContext();
    const verified = new Set([verifiedPriceId]);

    for (const key of STRIPE_PRICE_ENV_KEYS) {
      const priceId = process.env[key];
      if (!priceId) continue;
      if (!verified.has(priceId)) {
        const price = await stripeClient.prices
          .retrieve(priceId)
          .catch(error => {
            throw new Error(
              `Cannot retrieve Stripe test price configured by ${key}`,
              {
                cause: error,
              }
            );
          });
        expect(price.id, `Retrieved price for ${key}`).toBe(priceId);
        expect(price.livemode, `Expected a Stripe test price for ${key}`).toBe(
          false
        );
        verified.add(priceId);
      }
      console.log(
        `checkout/price-ids-resolve: ${key} resolved in Stripe test mode`
      );
    }
  });
}
