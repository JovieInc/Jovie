import 'server-only';
import type Stripe from 'stripe';
import { env } from '@/lib/env-server';

/**
 * Who sells Jovie subscriptions. One setting holds the answer, so a checkout
 * can never charge tax two ways. Unset means Jovie sells, as before.
 */
export type SubscriptionSeller = 'jovie' | 'link';

export function subscriptionSeller(): SubscriptionSeller {
  return env.STRIPE_SUBSCRIPTION_SELLER === 'link' ? 'link' : 'jovie';
}

/**
 * Stripe applies the account's dashboard default to any session that doesn't
 * say. Every session says, so a dashboard change can't alter a sale.
 */
export const SOLD_BY_JOVIE = {
  managed_payments: { enabled: false },
} as const satisfies Partial<Stripe.Checkout.SessionCreateParams>;

export function soldByLink(
  sale: { managed_payments?: { enabled: boolean } | null } | null | undefined
): boolean {
  return sale?.managed_payments?.enabled === true;
}

/** Link works out the tax and the buyer details. Stripe refuses ours beside it. */
export function sellerParams(
  seller = subscriptionSeller()
): Partial<Stripe.Checkout.SessionCreateParams> {
  return seller === 'link'
    ? { managed_payments: { enabled: true } }
    : {
        ...SOLD_BY_JOVIE,
        automatic_tax: { enabled: false },
        customer_update: { name: 'auto', address: 'auto' },
      };
}
