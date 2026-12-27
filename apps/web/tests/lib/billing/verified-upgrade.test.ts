import { describe, expect, it } from 'vitest';
import { formatVerifiedPriceLabel } from '@/lib/billing/verified-upgrade';

describe('verified price label', () => {
  it('formats currency labels and shows no price when unknown', () => {
    expect(
      formatVerifiedPriceLabel({
        priceId: 'price_month',
        amount: 900,
        currency: 'usd',
        interval: 'month',
        description: 'Pro monthly',
      })
    ).toBe('$9/mo');

    // No list-price fallback: an unknown price shows no price at all.
    expect(formatVerifiedPriceLabel(undefined)).toBeNull();
  });
});
