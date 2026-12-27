import fc from 'fast-check';
import type Stripe from 'stripe';
import { expect, it } from 'vitest';
import { firstRenewalFailure } from '@/lib/stripe/dunning';

it('never sends repeat payment failure notices', () => {
  fc.assert(
    fc.property(fc.integer(), attempt_count => {
      expect(
        firstRenewalFailure({
          livemode: true,
          amount_due: 1234,
          billing_reason: 'subscription_cycle',
          attempt_count,
        } as Stripe.Invoice)
      ).toBe(attempt_count === 1);
    })
  );
});
