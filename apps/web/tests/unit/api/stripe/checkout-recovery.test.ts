import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/stripe/checkout/route';
import { startCheckout } from '@/lib/billing/start-checkout';
import * as claim from '@/lib/claim/checkout-claim-state.server';

const redisLock = vi.hoisted(() => ({
  held: false,
  set: vi.fn(async () => {
    if (redisLock.held) return null;
    redisLock.held = true;
    return 'OK';
  }),
  del: vi.fn(async () => {
    redisLock.held = false;
    return 1;
  }),
}));
const {
  create,
  list,
  update,
  expire,
  retrieve,
  subscriptions,
  customer,
  capture,
  auth,
  contract,
} = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
  expire: vi.fn(),
  retrieve: vi.fn(),
  subscriptions: vi.fn(),
  customer: vi.fn(),
  capture: vi.fn(),
  auth: vi.fn(),
  contract: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: auth,
  getOptionalAuth: auth,
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: capture,
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  ensureStripeCustomer: customer,
}));
vi.mock(
  '@/lib/billing/price-lock.server',
  () => import('@/tests/fixtures/price-lock-list-mock')
);
vi.mock('@/lib/stripe/config', () => ({
  getActivePriceIds: () => ['monthly', 'annual'],
  getPriceMappingDetails: () => ({ plan: 'pro' }),
  isMaxPlanEnabled: () => true,
  PRICE_MAPPINGS: {},
  ACTIVE_PRICE_MAPPINGS: Object.fromEntries(
    ['monthly', 'annual'].map(key => [
      key,
      {
        currency: 'usd',
        amount: 100,
        interval: key === 'monthly' ? 'month' : 'year',
      },
    ])
  ),
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: vi.fn() }));
vi.mock('@/lib/redis', () => ({
  getRedis: () => redisLock,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    prices: { retrieve: contract },
    checkout: { sessions: { list, update, expire, retrieve } },
    subscriptions: { list: subscriptions },
  },
  createCheckoutSession: create,
  createBillingPortalSession: async () => ({
    id: 'portal',
    url: 'https://billing.stripe.com/portal',
  }),
}));

const origin = 'https://jov.ie';
const input = { priceId: 'monthly', source: 'onboarding' };
const url = 'https://checkout.stripe.com/pay';
const post = (body: object) =>
  POST(
    new NextRequest(origin + '/api/stripe/checkout', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  redisLock.held = false;
  auth.mockResolvedValue({ userId: 'buyer' });
  vi.spyOn(claim, 'readCheckoutClaimState').mockResolvedValue('clear');
  customer.mockResolvedValue({ success: true, customerId: 'customer' });
  contract.mockImplementation(async id => ({
    id,
    active: true,
    currency: 'usd',
    unit_amount: 100,
    type: 'recurring',
    billing_scheme: 'per_unit',
    recurring: {
      interval: id === 'monthly' ? 'month' : 'year',
      interval_count: 1,
      usage_type: 'licensed',
    },
    transform_quantity: null,
  }));
  subscriptions.mockResolvedValue({ data: [] });
  list.mockResolvedValue({ data: [] });
  create.mockResolvedValue({ id: 'session', url });
});
afterEach(() => {
  vi.useRealTimers();
});

function existing() {
  const { successUrl, cancelUrl, priceId, sourceKey } = create.mock.calls[0][0];
  return {
    id: 'session',
    url,
    mode: 'subscription',
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: { clerk_user_id: 'buyer', checkout_source: sourceKey },
    expires_at: Date.now() / 1000 + 3600,
    line_items: { data: [{ price: { id: priceId } }] },
  };
}
it('loses the first 200 across a bucket boundary and recovers the same payable session', async () => {
  vi.setSystemTime(299000);
  const request = vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
    const response = await post(JSON.parse(String(init?.body)));
    if (request.mock.calls.length === 1) {
      expect(response.status).toBe(200);
      list.mockResolvedValue({ data: [existing()] });
      return new Promise<Response>(() => {});
    }
    return response;
  });
  const report = vi.fn();
  const result = startCheckout(input, { request, report, origin });
  await vi.advanceTimersByTimeAsync(4000);
  expect((await result).url).toBe(url);
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].idempotencyKey.split(':').at(-1)).toBe(
    report.mock.calls[0][0].attemptId
  );
  expect(report).toHaveBeenCalledTimes(1);
});
it('reuses on a second press and expires before switching interval after back', async () => {
  const press = (priceId = 'monthly') =>
    post({ ...input, priceId, attemptId: crypto.randomUUID() });
  await press();
  list.mockResolvedValue({ data: [existing()] });
  await press();
  expect(create).toHaveBeenCalledTimes(1);
  await press('annual');
  expect(update).toHaveBeenCalledBefore(expire);
  expect(expire.mock.invocationCallOrder[0]).toBeLessThan(
    create.mock.invocationCallOrder[1]
  );
  expect(create).toHaveBeenCalledTimes(2);
});
it('replaces a session when the checkout source differs', async () => {
  await post(input);
  const previous = existing();
  previous.metadata.checkout_source = 'default';
  list.mockResolvedValue({ data: [previous] });
  await post({ ...input, attemptId: crypto.randomUUID() });
  expect(expire).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(2);
});
it('clears thirty sessions left open and still opens checkout in time', async () => {
  await post(input);
  const left = Array.from({ length: 30 }, (_, i) => {
    const session = existing();
    session.metadata.checkout_source = 'default';
    return { ...session, id: `left-${i}` };
  });
  list.mockResolvedValue({ data: left });
  const slow = () => new Promise(resolve => setTimeout(resolve, 150));
  update.mockImplementation(slow);
  expire.mockImplementation(slow);
  const result = post({ ...input, attemptId: crypto.randomUUID() });
  await vi.advanceTimersByTimeAsync(1000);
  expect((await result).status).toBe(200);
  expect(new Set(expire.mock.calls.map(([id]) => id)).size).toBe(30);
  expect(create).toHaveBeenCalledTimes(2);
});
it('rechecks subscriptions and opens the portal if payment wins the expiry race', async () => {
  await post(input);
  list.mockResolvedValue({ data: [existing()] });
  expire.mockRejectedValue(new Error('complete'));
  retrieve.mockResolvedValue({ status: 'complete' });
  subscriptions
    .mockResolvedValueOnce({ data: [] })
    .mockResolvedValue({ data: [{ status: 'active', items: { data: [] } }] });
  const response = await post({ ...input, priceId: 'annual' });
  expect(await response.json()).toMatchObject({
    alreadySubscribed: true,
    sessionId: 'portal',
  });
  expect(create).toHaveBeenCalledTimes(1);
});
it('returns checkout in progress when the customer lock is held', async () => {
  redisLock.held = true;
  const pending = post(input);
  await vi.advanceTimersByTimeAsync(8500);
  const response = await pending;
  expect(response.status).toBe(409);
  expect(capture).not.toHaveBeenCalled();
});
it('bounds a stalled Stripe read and prevents late creation', async () => {
  const pending = Promise.withResolvers<{ data: never[] }>();
  list.mockReturnValue(pending.promise);
  const result = post(input);
  await vi.advanceTimersByTimeAsync(9000);
  const response = await result;
  expect(response.status).toBe(503);
  expect(response.headers.get('retry-after')).toBeTruthy();
  expect(await response.json()).toEqual({ code: 'checkout_slow' });
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({ severity: 'blocked', failureCode: 'timeout' })
  );
  pending.resolve({ data: [] });
  await vi.advanceTimersByTimeAsync(1000);
  expect(create).not.toHaveBeenCalled();
});
it.each([true, false])(
  'bounds real retry backoff after Stripe 503 (recovers %s)',
  async recovers => {
    const down = Object.assign(new Error('unavailable'), { statusCode: 503 });
    if (recovers) create.mockRejectedValueOnce(down);
    else create.mockRejectedValue(down);
    const response = post({ ...input, attemptId: crypto.randomUUID() });
    await vi.advanceTimersByTimeAsync(3000);
    expect((await response).status).toBe(recovers ? 200 : 503);
    expect(create).toHaveBeenCalledTimes(recovers ? 2 : 3);
    expect(
      new Set(create.mock.calls.map(([args]) => args.idempotencyKey)).size
    ).toBe(1);
  }
);
