import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/mobile/v1/plan/route';

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  entitlements: vi.fn(),
  usage: vi.fn(),
  billing: vi.fn(),
  failed: vi.fn(),
  lock: vi.fn(),
  subscription: vi.fn(),
}));
vi.mock('@/lib/mobile/ready-profile-route', () => ({
  resolveMobileReadyProfile: mocks.resolve,
}));
vi.mock('@/lib/entitlements/server', () => ({
  getAppUserEntitlements: mocks.entitlements,
}));
vi.mock('@/app/api/chat/usage/route', () => ({
  buildChatUsageSnapshot: mocks.usage,
}));
vi.mock('@/lib/stripe/customer-sync/billing-info', () => ({
  getUserBillingInfoByAppId: mocks.billing,
}));
vi.mock('@/lib/billing/card-failed', () => ({ hasFailedCard: mocks.failed }));
vi.mock('@/lib/billing/price-lock.server', () => ({
  ensurePriceLockForUser: mocks.lock,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { subscriptions: { retrieve: mocks.subscription } },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/utils/logger', () => ({ logger: { warn: vi.fn() } }));

const url = 'https://example.test/api/mobile/v1/plan';
const read = async () => {
  const response = await GET(
    new NextRequest(url, { headers: { authorization: 'Bearer demo' } })
  );
  return { response, body: await response.json() };
};
const usage = {
  weeklyLimit: 15,
  remaining: 4,
  isNearLimit: false,
  resetAt: '2027-01-05T17:00:00.000Z',
};
const end = Date.parse('2027-01-12T17:00:00.000Z') / 1000;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({
    ok: true,
    context: { clerkUserId: 'owner', profile: { id: 'artist' } },
  });
  mocks.entitlements.mockResolvedValue({
    plan: 'free',
    isPro: false,
    isTrialing: false,
  });
  mocks.usage.mockResolvedValue(usage);
  mocks.billing.mockResolvedValue({
    success: true,
    data: { isPro: false, stripeCustomerId: null, stripeSubscriptionId: null },
  });
  mocks.failed.mockResolvedValue(false);
  mocks.lock.mockResolvedValue({
    currency: 'usd',
    monthlyAmountCents: 1500,
    yearlyAmountCents: null,
    priceVersionId: 'earlier',
  });
});

describe('the plan on the iPhone', () => {
  it('needs a session token', async () => {
    const response = await GET(new NextRequest(url));
    expect(response.status).toBe(401);
    expect(mocks.entitlements).not.toHaveBeenCalled();
  });

  it('shows Free its messages and its own promised price', async () => {
    const { response, body } = await read();
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(body).toMatchObject({
      contract: 'jovie.plan/v1',
      verified: true,
      name: 'Free',
      paid: false,
      messages: { limit: 15, remaining: 4, nearLimit: false },
      cardFailed: false,
      renewsAt: null,
      offer: {
        name: 'Jovie Pro',
        amountCents: 1500,
        currency: 'usd',
        messages: 70,
      },
    });
    expect(body.offer.adds).toEqual([
      { label: 'Messages to Jovie', value: '70 a week' },
      { label: 'Saved contacts', value: 'No limit' },
      { label: 'Playlist pitches', value: '5 a release' },
      { label: 'Merch from your covers', value: 'Included' },
      { label: 'Verified badge', value: 'Included' },
    ]);
  });

  it.each([
    [{ status: 'active' }, 'renewsAt'],
    [{ status: 'active', cancel_at_period_end: true }, 'endsAt'],
    [{ status: 'past_due' }, null],
  ])('reads the date from %o', async (state, field) => {
    mocks.entitlements.mockResolvedValue({
      plan: 'pro',
      isPro: true,
      isTrialing: false,
    });
    mocks.billing.mockResolvedValue({
      success: true,
      data: { isPro: true, stripeCustomerId: 'c', stripeSubscriptionId: 's' },
    });
    mocks.subscription.mockResolvedValue({
      cancel_at: null,
      items: { data: [{ current_period_end: end }] },
      ...state,
    });
    const { body } = await read();
    const dates = { renewsAt: null, endsAt: null };
    expect(body).toMatchObject({
      paid: true,
      offer: null,
      ...dates,
      ...(field ? { [field]: '2027-01-12T17:00:00.000Z' } : {}),
    });
    expect(mocks.lock).not.toHaveBeenCalled();
  });

  it('says when the card failed', async () => {
    mocks.billing.mockResolvedValue({
      success: true,
      data: {
        isPro: false,
        stripeCustomerId: 'c',
        stripeSubscriptionId: null,
      },
    });
    mocks.failed.mockResolvedValue(true);
    expect((await read()).body.cardFailed).toBe(true);
    expect(mocks.failed).toHaveBeenCalledWith('c');
  });

  it('never calls anyone Free while billing is down', async () => {
    mocks.entitlements.mockResolvedValue({
      plan: 'free',
      isPro: false,
      isTrialing: false,
      billingVerification: 'unavailable',
    });
    mocks.usage.mockRejectedValue(new Error('no store'));
    const { body } = await read();
    expect(body).toMatchObject({
      verified: false,
      messages: null,
      offer: null,
      cardFailed: false,
    });
    expect(mocks.billing).not.toHaveBeenCalled();
  });

  it('keeps the plan when the price or the date is out of reach', async () => {
    mocks.lock.mockRejectedValue(new Error('retired price'));
    expect((await read()).body).toMatchObject({ verified: true, offer: null });
  });
});
