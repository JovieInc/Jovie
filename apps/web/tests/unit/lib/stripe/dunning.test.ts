import type Stripe from 'stripe';
import { expect, it } from 'vitest';
import { firstRenewalFailure } from '@/lib/stripe/dunning';

it('requires a first, live renewal failure with an amount due', () => {
  const invoice = {
    livemode: true,
    amount_due: 1234,
    attempt_count: 1,
    billing_reason: 'subscription_cycle',
  } as Stripe.Invoice;
  expect(firstRenewalFailure(invoice)).toBe(true);
  for (const patch of [
    { livemode: false },
    { attempt_count: 2 },
    { billing_reason: 'subscription_create' as const },
    { amount_due: 0 },
  ])
    expect(firstRenewalFailure({ ...invoice, ...patch })).toBe(false);
});
