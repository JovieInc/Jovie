import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addedTaxTerms } from '@/app/onboarding/checkout/checkout-copy';
import { assertCheckoutPriceContract } from '@/lib/stripe/price-contract';
import { invoiceRevenue } from './invoice-amounts';
import { allClaims, claim } from './offer/claims';
import {
  checkTaxPortal,
  salesTaxMode,
  shouldMentionSalesTax,
} from './sales-tax';
import {
  migrateSubscription,
  migrationOptions,
} from './subscription-tax-migration';

const config = vi.hoisted(() => ({ STRIPE_SALES_TAX: 'added' }));
vi.mock('@/lib/env-server', () => ({ env: config }));
vi.mock('@/lib/stripe/config', () => ({ ACTIVE_PRICE_MAPPINGS: {} }));
const update = vi.fn();
const retrieve = vi.fn();
const list = vi.fn();
const stripe = {
  tax: { settings: { retrieve } },
  subscriptions: { update },
  billingPortal: { configurations: { list } },
} as unknown as Stripe;
const price = {
  id: 'price_lock',
  active: true,
  unit_amount: 1200,
  currency: 'usd',
  billing_scheme: 'per_unit',
  type: 'recurring',
  recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  transform_quantity: null,
  tax_behavior: 'exclusive',
} as Stripe.Price;
const sub = {
  id: 'sub_test',
  metadata: { clerk_user_id: 'test' },
  status: 'active',
  items: { data: [{ price }] },
  customer: {
    address: { country: 'US' },
    tax: {
      location: { source: 'billing_address' },
      automatic_tax: 'supported',
    },
  },
  automatic_tax: { enabled: false },
} as unknown as Stripe.Subscription;
beforeEach(() => {
  vi.clearAllMocks();
  config.STRIPE_SALES_TAX = 'added';
});
describe('sales tax', () => {
  it('discloses added tax on the displayed pre-tax price only when enabled', () => {
    expect(shouldMentionSalesTax()).toBe(true);
    for (const priceLabel of ['$20', '$12']) {
      expect(addedTaxTerms(priceLabel, 'month')).toBe(
        `${priceLabel} monthly plus any sales tax, until you cancel.`
      );
    }
    config.STRIPE_SALES_TAX = 'off';
    expect(shouldMentionSalesTax()).toBe(false);
  });
  it('fails safe on unknown configuration', () => {
    config.STRIPE_SALES_TAX = 'true';
    expect(salesTaxMode()).toBe('off');
    expect(shouldMentionSalesTax()).toBe(false);
    expect(claim('billing.sales_tax')).toBeNull();
    expect(allClaims(undefined, 'included')).toContainEqual({
      id: 'billing.sales_tax',
      text: 'Sales tax included.',
    });
  });
  it('validates the $12 lock against explicit and inherited behavior', async () => {
    const check = (behavior: Stripe.Price['tax_behavior']) =>
      assertCheckoutPriceContract(
        price.id,
        async () => ({ ...price, tax_behavior: behavior }),
        { amountCents: 1200, currency: 'usd', interval: 'month' },
        stripe
      );
    await expect(check('inclusive')).rejects.toThrow('exclusive');
    await check('exclusive');
    expect(retrieve).not.toHaveBeenCalled();
    retrieve.mockResolvedValue({ defaults: { tax_behavior: 'exclusive' } });
    await check('unspecified');
    config.STRIPE_SALES_TAX = 'included';
    await expect(check('unspecified')).rejects.toThrow('inclusive');
    await check('inclusive');
  });
  it.each([
    [2190, 2000],
    [2000, 1826],
    [1000, 913],
    [2000, 2000],
  ])('excludes tax after discounts on %i', (total, net) => {
    expect(
      invoiceRevenue({
        amount_paid: total,
        total,
        total_excluding_tax: net,
        total_taxes: null,
      })
    ).toBe(net);
  });
  it('keeps portal changes behind app validation', async () => {
    list.mockResolvedValue({
      data: [{ features: { subscription_update: { enabled: true } } }],
    });
    await expect(checkTaxPortal(stripe)).rejects.toThrow(
      'disable subscription updates'
    );
  });
  it('requires independent confirmations', () => {
    expect(migrationOptions('sk_test_fixture', []).apply).toBe(false);
    expect(() => migrationOptions('sk_test_fixture', ['--apply'])).toThrow(
      '--confirm'
    );
    expect(() =>
      migrationOptions(['sk', 'live', 'fixture'].join('_'), [
        '--apply',
        '--confirm',
      ])
    ).toThrow('--allow-live');
  });
  it('only updates verified billing locations on explicit apply', async () => {
    expect(await migrateSubscription(stripe, sub, false)).toBe('would enable');
    expect(
      await migrateSubscription(stripe, { ...sub, customer: 'cus_none' }, true)
    ).toBe('needs billing address');
    expect(update).not.toHaveBeenCalled();
    await migrateSubscription(stripe, sub, true);
    expect(update).toHaveBeenCalledWith(sub.id, {
      automatic_tax: { enabled: true },
      proration_behavior: 'none',
    });
  });
});
