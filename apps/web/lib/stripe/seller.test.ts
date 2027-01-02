import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerEnvSchema } from '@/lib/env-server-schema';

const mocks = vi.hoisted(() => ({
  create: vi.fn(async () => ({ id: 'cs_new' })),
  update: vi.fn(),
  expire: vi.fn(),
}));
vi.mock('@/lib/db/cache', () => ({
  cacheQuery: vi.fn(),
  invalidateCache: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://example.test' },
}));
vi.mock('stripe', () => ({
  default: class {
    checkout = { sessions: mocks };
  },
}));

import { reconcileCheckouts } from './checkout-sessions';
import { createCheckoutSession } from './client';
import { soldByLink, subscriptionSeller } from './seller';

const SETTING = 'STRIPE_SUBSCRIPTION_SELLER';
const target = {
  priceId: 'price_pro',
  source: 'onboarding',
  successUrl: 'https://example.test/success',
  cancelUrl: 'https://example.test/cancel',
};
async function sell() {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_mock');
  await createCheckoutSession({
    ...target,
    customerId: 'cus_test',
    userId: 'user_test',
    plan: 'pro',
    idempotencyKey: 'checkout:user_test',
    priceCheck: Promise.resolve(),
  } as unknown as Parameters<typeof createCheckoutSession>[0]);
  return mocks.create.mock.calls.at(-1) as unknown as [
    Stripe.Checkout.SessionCreateParams,
    Stripe.RequestOptions,
  ];
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('who sells a subscription', () => {
  it('is Jovie until the setting says link, and the schema takes no other word', async () => {
    for (const value of [undefined, '', 'jovie', 'LINK', 'on']) {
      vi.stubEnv(SETTING, value);
      expect(subscriptionSeller()).toBe('jovie');
    }
    const field = ServerEnvSchema.shape[SETTING];
    expect(field.safeParse('link').success).toBe(true);
    expect(field.safeParse('on').success).toBe(false);

    const [params, options] = await sell();
    expect(params).toMatchObject({
      managed_payments: { enabled: false },
      automatic_tax: { enabled: false },
      customer_update: { name: 'auto', address: 'auto' },
    });
    expect(options.idempotencyKey).toBe('checkout:user_test');
  });

  it('is Link alone when set: none of our own tax or buyer settings beside it', async () => {
    vi.stubEnv(SETTING, 'link');
    const [params, options] = await sell();
    expect(params.managed_payments).toEqual({ enabled: true });
    // Stripe refuses a managed session that carries any of these.
    for (const ours of [
      'automatic_tax',
      'customer_update',
      'tax_id_collection',
      'invoice_creation',
      'payment_method_types',
    ])
      expect(params).not.toHaveProperty(ours);
    expect(params.allow_promotion_codes).toBe(true);
    expect(params.subscription_data?.metadata).toMatchObject({
      clerk_user_id: 'user_test',
    });
    expect(options.idempotencyKey).toBe('checkout:user_test:link');
  });

  it('never reopens a checkout that the other seller started', async () => {
    const open = (enabled: boolean) =>
      ({
        id: `cs_${enabled}`,
        url: 'https://checkout.stripe.com/c/demo',
        expires_at: Date.now() / 1000 + 3600,
        metadata: { checkout_source: target.source },
        success_url: target.successUrl,
        cancel_url: target.cancelUrl,
        line_items: { data: [{ price: { id: target.priceId } }] },
        managed_payments: { enabled },
      }) as unknown as Stripe.Checkout.Session;
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_mock');
    for (const [setting, kept, closed] of [
      ['jovie', 'cs_false', 'cs_true'],
      ['link', 'cs_true', 'cs_false'],
    ] as const) {
      vi.stubEnv(SETTING, setting);
      mocks.expire.mockClear();
      const reused = await reconcileCheckouts(
        [open(true), open(false)],
        target,
        () => ({})
      );
      expect(reused?.id).toBe(kept);
      expect(mocks.expire.mock.calls.map(([id]) => id)).toEqual([closed]);
    }
  });

  it('reads the seller off an old sale that never named one', () => {
    for (const sale of [null, undefined, {}, { managed_payments: null }])
      expect(soldByLink(sale)).toBe(false);
  });

  it('pins tips and merch to Jovie, so a dashboard default cannot claim them', () => {
    const root = join(__dirname, '../..');
    for (const file of [
      'app/api/tips/create-checkout/route.ts',
      'lib/merch/orders.ts',
    ])
      expect(readFileSync(join(root, file), 'utf8')).toMatch(
        /(SessionCreateParams = \{|sessions\.create\(\{)\n(\s*\/\/.*\n)*\s*\.\.\.SOLD_BY_JOVIE,/
      );
  });
});
