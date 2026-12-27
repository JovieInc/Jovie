import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import {
  getCurrentPriceVersion,
  PRICE_VERSIONS,
} from '@/lib/billing/price-versions';
import { PRO_AMOUNT_CENTS } from '@/tests/e2e/helpers/pro-offer';
import {
  expectedProCentsForSignupDay,
  proAmountForSignupDay,
  requireChargedPrice,
} from '@/tests/e2e/helpers/signup-price';

function session(cents: number, unitCents = cents) {
  return {
    livemode: false,
    currency: 'usd',
    amount_total: cents,
    line_items: {
      data: [
        {
          price: {
            id: 'price_test',
            unit_amount: unitCents,
            recurring: { interval: 'month' },
          },
        },
      ],
    },
  } as unknown as Stripe.Checkout.Session;
}

describe('the price a checkout walk expects', () => {
  it('keeps artists at the price of the day they signed up', () => {
    expect(expectedProCentsForSignupDay('2026-10-20')).toBe(1200);
    expect(expectedProCentsForSignupDay('2026-12-24')).toBe(1200);
    expect(expectedProCentsForSignupDay('2026-12-25')).toBe(2000);
  });

  it('writes the price the way checkout shows it', () => {
    expect(proAmountForSignupDay('2026-12-24')).toBe('$12');
    expect(proAmountForSignupDay('2026-12-25')).toBe('$20');
  });

  it('charges an artist who joins on the current offer the listed price', () => {
    const { introducedOn } = getCurrentPriceVersion();
    expect(expectedProCentsForSignupDay(introducedOn)).toBe(PRO_AMOUNT_CENTS);
  });

  it('agrees with every price version the product knows', () => {
    for (const version of PRICE_VERSIONS) {
      expect(expectedProCentsForSignupDay(version.introducedOn)).toBe(
        version.monthlyUsd * 100
      );
    }
  });

  it('refuses a day it has no price for', () => {
    expect(() => expectedProCentsForSignupDay('2026-10-19')).toThrow(
      'No recorded Pro price'
    );
    expect(() => expectedProCentsForSignupDay('Dec 25')).toThrow('YYYY-MM-DD');
  });

  it('accepts only the one amount the signup day calls for', () => {
    expect(requireChargedPrice(session(1200), 1200)).toBe('price_test');
    expect(() => requireChargedPrice(session(2000), 1200)).toThrow(
      'must charge 1200'
    );
    expect(() => requireChargedPrice(session(1200), 2000)).toThrow(
      'must charge 2000'
    );
    expect(() => requireChargedPrice(session(1200, 2000), 1200)).toThrow(
      'must charge 1200'
    );
  });
});
