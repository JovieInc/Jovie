import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  mode: 'off',
  retrieve: vi.fn(),
  create: vi.fn(),
}));
vi.mock('@/lib/db/cache', () => ({
  cacheQuery: vi.fn(),
  invalidateCache: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/env-server', () => ({
  env: {
    get STRIPE_SALES_TAX() {
      return mocks.mode;
    },
    STRIPE_SECRET_KEY: 'sk_test_mock',
  },
}));
vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://example.test' },
}));
vi.mock('./config', () => ({
  ACTIVE_PRICE_MAPPINGS: {
    price_visibility: { amount: 19900, currency: 'usd', interval: 'month' },
  },
}));
vi.mock('stripe', () => ({
  default: class {
    prices = { retrieve: mocks.retrieve };
    checkout = { sessions: { create: mocks.create } };
  },
}));

import { createCheckoutSession } from './client';

const args = {
  customerId: 'cus_test',
  priceId: 'price_visibility',
  userId: 'user_test',
  plan: 'pro',
  successUrl: 'https://example.test/success',
  cancelUrl: 'https://example.test/cancel',
};
beforeEach(() => {
  mocks.mode = 'off';
  vi.clearAllMocks();
  mocks.retrieve.mockResolvedValue({
    id: 'price_visibility',
    active: true,
    currency: 'usd',
    unit_amount: 19900,
    type: 'recurring',
    billing_scheme: 'per_unit',
    transform_quantity: null,
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  });
  mocks.create.mockResolvedValue({ id: 'cs_test' });
});
describe('checkout validates billable price before session creation', () => {
  it('preserves every off-mode parameter', async () => {
    await createCheckoutSession(args);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create.mock.calls[0][0].automatic_tax.enabled).toBe(false);
    expect(mocks.create.mock.calls[0][0]).not.toHaveProperty(
      'billing_address_collection'
    );
    expect(mocks.create.mock.calls[0]).toMatchInlineSnapshot(`
      [
        {
          "allow_promotion_codes": true,
          "automatic_tax": {
            "enabled": false,
          },
          "cancel_url": "https://example.test/cancel",
          "customer": "cus_test",
          "customer_update": {
            "address": "auto",
            "name": "auto",
          },
          "line_items": [
            {
              "price": "price_visibility",
              "quantity": 1,
            },
          ],
          "metadata": {
            "clerk_user_id": "user_test",
            "plan": "pro",
          },
          "mode": "subscription",
          "subscription_data": {
            "metadata": {
              "clerk_user_id": "user_test",
              "plan": "pro",
            },
          },
          "success_url": "https://example.test/success",
        },
        undefined,
      ]
    `);
  });
  it.each([
    ['added', 'exclusive', 'Plus sales tax where it applies.'],
    ['included', 'inclusive', 'Sales tax included.'],
  ])(
    'collects billing address and preserves promotions for %s',
    async (mode, behavior, message) => {
      mocks.mode = mode;
      const price = await mocks.retrieve();
      mocks.retrieve.mockResolvedValue({ ...price, tax_behavior: behavior });
      await createCheckoutSession(args);
      expect(mocks.create.mock.calls[0][0]).toMatchObject({
        automatic_tax: { enabled: true },
        billing_address_collection: 'required',
        customer_update: { address: 'auto', name: 'auto' },
        allow_promotion_codes: true,
        custom_text: { submit: { message } },
      });
    }
  );
  it('creates the exact matched single-price subscription', async () => {
    await expect(createCheckoutSession(args)).resolves.toEqual({
      id: 'cs_test',
    });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [{ price: 'price_visibility', quantity: 1 }],
        mode: 'subscription',
      }),
      undefined
    );
    // The chat and the offer copy promise a plain paid subscription: no trial
    // and no card-free start. A trial/payment-method change here must also
    // change lib/chat/prompts/onboarding.ts.
    const params = mocks.create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(params).not.toHaveProperty('payment_method_collection');
    expect(
      (params.subscription_data as Record<string, unknown>) ?? {}
    ).not.toHaveProperty('trial_period_days');
    expect(mocks.retrieve.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0]
    );
  });
  it('persists optional correlation IDs on session and subscription metadata', async () => {
    await createCheckoutSession({
      ...args,
      correlation: {
        claimId: 'claim_abc',
        runId: 'run_def',
        candidateId: 'candidate_ghi',
        offerVersion: 'launch-acquisition:premade-artist-profile:v1',
        firstTouch: 'claim_invite',
      },
    });

    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          clerk_user_id: 'user_test',
          plan: 'pro',
          claim_id: 'claim_abc',
          run_id: 'run_def',
          candidate_id: 'candidate_ghi',
          offer_version: 'launch-acquisition:premade-artist-profile:v1',
          first_touch: 'claim_invite',
        }),
        subscription_data: expect.objectContaining({
          metadata: expect.objectContaining({
            clerk_user_id: 'user_test',
            plan: 'pro',
            claim_id: 'claim_abc',
            run_id: 'run_def',
            candidate_id: 'candidate_ghi',
            offer_version: 'launch-acquisition:premade-artist-profile:v1',
            first_touch: 'claim_invite',
          }),
        }),
      }),
      undefined
    );
  });

  it('omits correlation keys for legacy callers with no optional fields', async () => {
    await createCheckoutSession(args);
    const created = mocks.create.mock.calls[0][0] as {
      metadata: Record<string, string>;
      subscription_data: { metadata: Record<string, string> };
    };
    expect(created.metadata).toEqual({
      clerk_user_id: 'user_test',
      plan: 'pro',
    });
    expect(created.subscription_data.metadata).toEqual({
      clerk_user_id: 'user_test',
      plan: 'pro',
    });
  });

  it('never creates a session for an old $39 price', async () => {
    mocks.retrieve.mockResolvedValue({
      id: 'price_visibility',
      active: true,
      currency: 'usd',
      unit_amount: 3900,
    });
    await expect(createCheckoutSession(args)).rejects.toThrow('does not match');
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('never creates a session for a price from another Stripe account', async () => {
    mocks.retrieve.mockRejectedValue(
      new Error("No such price: 'price_visibility'")
    );
    await expect(createCheckoutSession(args)).rejects.toThrow('No such price');
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('never asks Stripe for a session when the price is not a published offer', async () => {
    await expect(
      createCheckoutSession({ ...args, priceId: 'price_unverified' })
    ).rejects.toThrow('not available for new subscriptions');
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('never creates a session when Stripe price retrieval fails', async () => {
    mocks.retrieve.mockRejectedValue(new Error('Stripe unavailable'));
    await expect(createCheckoutSession(args)).rejects.toThrow(
      'Stripe unavailable'
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
