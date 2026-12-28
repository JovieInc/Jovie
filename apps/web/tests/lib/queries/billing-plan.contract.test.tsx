import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/billing/status/route';
import { getEntitlements } from '@/lib/entitlements/registry';
import { getAppUserEntitlements } from '@/lib/entitlements/server';
import { billingStatusQueryOptions } from '@/lib/queries/useBillingStatusQuery';
import { usePlanGate } from '@/lib/queries/usePlanGate';

const billing = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'artist' }),
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: billing,
  getUserBillingInfoByAppId: billing,
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => null }));
vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: async () => [],
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ['free', 'free', false, 0, 'free'],
  ['active trial', 'trial', false, 1, 'trial'],
  ['expired trial', 'trial', false, -1, 'free'],
  ['paid', 'pro', true, 0, 'pro'],
  ['paid after a trial', 'trial', true, -1, 'pro'],
  ['cancelled', 'pro', false, 0, 'free'],
] as const)(
  'matches server entitlements for %s',
  async (_, plan, isPro, days, expected) => {
    const trialEndsAt = days ? new Date(Date.now() + days * 86400000) : null;
    billing.mockReturnValue({
      success: true,
      data: {
        plan,
        isPro,
        trialEndsAt,
        stripeSubscriptionId: isPro ? 'sub_test' : null,
        stripePriceId: null,
        stripeCustomerId: null,
      },
    });
    const server = await getAppUserEntitlements('artist');
    expect(server.plan).toBe(expected);
    const response = await GET();
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect.soft(payload).toMatchObject({
      plan: expected,
      isPro,
      trialEndsAt: trialEndsAt?.toISOString() ?? null,
    });
    vi.stubGlobal('fetch', async () => Response.json(payload));
    const client = new QueryClient();
    await client.fetchQuery(billingStatusQueryOptions);
    const { result, unmount } = renderHook(() => usePlanGate(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    expect
      .soft(result.current)
      .toMatchObject({ plan: expected, isPro, isTrialing: server.isTrialing });
    const { booleans, limits } = getEntitlements(expected);
    // The registry includes runtime keys omitted by the public hook and server types.
    for (const key of Object.keys({ ...booleans, ...limits })) {
      expect(server).toHaveProperty(key);
      expect
        .soft(result.current, key)
        .toHaveProperty(key, Reflect.get(server, key));
    }
    unmount();
    client.clear();
  }
);

it('recovers a flattened trial from old status and rechecks expiry in the query cache', async () => {
  const trialEndsAt = new Date(Date.now() + 86400000).toISOString();
  const legacy = { plan: 'free', isPro: false, trialEndsAt };
  vi.stubGlobal('fetch', async () => Response.json(legacy));
  const client = new QueryClient();
  const status = await client.fetchQuery(billingStatusQueryOptions);
  expect(status.plan).toBe('trial');
  client.setQueryData(billingStatusQueryOptions.queryKey, {
    ...status,
    ...legacy,
  });
  const { result, unmount, rerender } = renderHook(() => usePlanGate(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  expect(result.current).toMatchObject({
    isPro: false,
    isTrialing: true,
    canAccessAdPixels: true,
    trialEndsAt,
  });
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(trialEndsAt));
  rerender();
  expect(result.current).toMatchObject({
    plan: 'free',
    isTrialing: false,
    canAccessAdPixels: false,
  });
  unmount();
  client.clear();
});
