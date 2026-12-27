import type Stripe from 'stripe';

export function firstRenewalFailure(invoice: Stripe.Invoice) {
  return (
    invoice.livemode &&
    invoice.billing_reason === 'subscription_cycle' &&
    invoice.attempt_count === 1 &&
    invoice.amount_due > 0
  );
}
