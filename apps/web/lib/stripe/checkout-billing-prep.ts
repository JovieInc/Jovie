import 'server-only';

import { resolveCheckoutPriceForUser } from '@/lib/billing/price-lock.server';
import type { CheckoutOptions } from './checkout-sessions';
import { ensureStripeCustomer } from './customer-sync';
import { withStripeRetry } from './retry';

/** Price lock and Stripe customer are independent; resolve them in parallel. */
export async function resolveCheckoutBillingContext(
  userId: string,
  priceId: string,
  options: CheckoutOptions
) {
  const [priceResolved, customerId] = await Promise.all([
    resolveCheckoutPriceForUser(userId, priceId),
    withStripeRetry('ensureStripeCustomer', async () => {
      const result = await ensureStripeCustomer(options);
      if (!result.success || !result.customerId) {
        throw new Error(result.error ?? 'Failed to create customer');
      }
      return result.customerId;
    }),
  ]);
  return { ...priceResolved, customerId };
}
