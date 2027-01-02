// @vitest-environment node
import Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import { assertCheckoutPriceContract } from '@/lib/stripe/price-contract';
import { startEmulators } from './kit';
import { price, priceId } from './stripe/billing';

vi.mock('@/lib/stripe/config', async () => {
  const { priceId, price } = await import('./stripe/billing');
  return {
    ACTIVE_PRICE_MAPPINGS: {
      [priceId]: {
        amount: price.unit_amount,
        currency: price.currency,
        interval: price.recurring.interval,
      },
    },
  };
});
it('rejects the same ten billable faults after SDK transport', async () => {
  const kit = await startEmulators({
    services: ['stripe'],
    appUrl: 'http://localhost:3000',
  });
  try {
    const api = new Stripe(kit.env.STRIPE_SECRET_KEY, {
      host: '127.0.0.1',
      port: Number(new URL(kit.url('stripe')).port),
      protocol: 'http',
    });
    const retrieve = () => api.prices.retrieve(priceId);
    await assertCheckoutPriceContract(priceId, retrieve);
    for (const fault of [
      { unit_amount: 3900 },
      { currency: 'eur' },
      { active: false },
      { id: 'other' },
      { type: 'one_time' },
      { billing_scheme: 'tiered' },
      { transform_quantity: { divide_by: 10, round: 'up' } },
      { recurring: null },
      { recurring: { ...price.recurring, interval: 'year' } },
      { recurring: { ...price.recurring, interval_count: 2 } },
    ]) {
      await expect(
        assertCheckoutPriceContract(
          priceId,
          async () => ({ ...(await retrieve()), ...fault }) as Stripe.Price
        )
      ).rejects.toThrow('does not match');
    }
  } finally {
    await kit.close();
  }
});
