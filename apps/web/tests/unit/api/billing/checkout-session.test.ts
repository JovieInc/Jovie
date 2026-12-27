import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  repair: vi.fn(),
  userId: 'app-user-1' as string | null,
  getCachedAuth: vi.fn(async () => ({ userId: 'app-user-1' as string | null })),
  session: {} as Record<string, unknown>,
  threadRows: [] as Array<{ id: string }>,
  threadWhere: vi.fn<(condition: SQL) => void>(),
  profileRows: [] as Array<{
    clerkId?: string | null;
    activeProfileId?: string | null;
    isClaimed: boolean | null;
    isPublic?: boolean | null;
    username?: string | null;
  }>,
  proofPending: false,
  proofPendingArgs: [] as Array<[string, string | null | undefined]>,
  recordedStages: [] as string[],
  entitlement: {
    userId: 'app-user-1',
    plan: 'pro',
    isPro: true,
    billingVerification: 'verified',
  } as {
    userId: string | null;
    plan: string;
    isPro: boolean;
    billingVerification: string;
  },
  billing: {
    success: true,
    data: {
      stripeCustomerId: 'cus_test',
      stripeSubscriptionId: 'sub_test',
      stripePriceId: 'price_pro',
    },
  } as {
    success: boolean;
    data?: {
      userId?: string;
      isPro?: boolean;
      billingVersion?: number;
      stripeCustomerId: string | null;
      stripeSubscriptionId: string | null;
      stripePriceId: string | null;
    };
  },
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  hasProofPendingProfile: async (
    appUserId: string,
    profileId?: string | null
  ) => {
    mocks.proofPendingArgs.push([appUserId, profileId]);
    return mocks.proofPending;
  },
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: async (_id: unknown, stage: string) => {
    mocks.recordedStages.push(stage);
    return true;
  },
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mocks.getCachedAuth,
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    checkout: { sessions: { retrieve: async () => mocks.session } },
  },
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => mocks.entitlement,
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: async () => mocks.billing,
  updateUserBillingStatus: mocks.repair,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          mocks.threadWhere(condition);
          return { limit: async () => mocks.threadRows };
        },
        leftJoin: () => ({
          where: () => ({ limit: async () => mocks.profileRows }),
        }),
      }),
    }),
  },
}));

function request() {
  return new NextRequest(
    'http://localhost/api/billing/checkout-session?session_id=cs_test_1'
  );
}

describe('GET /api/billing/checkout-session', () => {
  beforeEach(() => {
    mocks.userId = 'app-user-1';
    mocks.threadRows = [];
    mocks.threadWhere.mockClear();
    mocks.getCachedAuth.mockReset();
    mocks.getCachedAuth.mockImplementation(async () => ({
      userId: mocks.userId,
    }));
    mocks.session = {
      mode: 'subscription',
      status: 'complete',
      payment_status: 'paid',
      customer: 'cus_test',
      metadata: { clerk_user_id: 'app-user-1', plan: 'pro' },
      line_items: { data: [{ price: { id: 'price_pro' } }] },
      subscription: {
        id: 'sub_test',
        status: 'active',
        customer: 'cus_test',
        items: { data: [{ price: { id: 'price_pro' } }] },
      },
    };
    mocks.entitlement = {
      userId: 'app-user-1',
      plan: 'pro',
      isPro: true,
      billingVerification: 'verified',
    };
    mocks.billing = {
      success: true,
      data: {
        stripeCustomerId: 'cus_test',
        stripeSubscriptionId: 'sub_test',
        stripePriceId: 'price_pro',
      },
    };
    mocks.profileRows = [
      { activeProfileId: 'profile-1', isClaimed: true, isPublic: true },
    ];
    mocks.proofPending = false;
    mocks.proofPendingArgs = [];
    mocks.recordedStages = [];
  });

  it.each(['owned', 'missing', 'pending', 'invalid'] as const)(
    'returns the thread only when the receipt is confirmed and the thread is owned (%s)',
    async scenario => {
      const threadId = 'e2346d43-612a-4adc-8771-8bff98aa33c4';
      mocks.session.metadata = {
        clerk_user_id: 'app-user-1',
        plan: 'pro',
        return_chat_thread_id: scenario === 'invalid' ? '/app/chat' : threadId,
      };
      if (scenario === 'owned') mocks.threadRows = [{ id: threadId }];
      if (scenario === 'pending') mocks.entitlement.isPro = false;

      const { GET } = await import('@/app/api/billing/checkout-session/route');
      const body = await (await GET(request())).json();

      expect(body.status).toBe(
        scenario === 'pending' ? 'pending' : 'confirmed'
      );
      expect(body.returnChatThreadId).toBe(
        scenario === 'owned' ? threadId : undefined
      );
      if (scenario === 'owned' || scenario === 'missing') {
        const [condition] = mocks.threadWhere.mock.calls[0];
        const { params } = new PgDialect().sqlToQuery(condition);
        expect(params).toEqual([threadId, 'app-user-1', 'profile-1', 'OV | %']);
      } else {
        expect(mocks.threadWhere).not.toHaveBeenCalled();
      }
    }
  );

  it('marks a paid buyer without a claimed profile as needing one', async () => {
    mocks.profileRows = [{ isClaimed: null }];
    const { GET } = await import('@/app/api/billing/checkout-session/route');

    const body = await (await GET(request())).json();
    expect(body).toEqual({
      status: 'confirmed',
      paymentStatus: 'paid',
      plan: 'pro',
      priceId: 'price_pro',
      needsProfile: true,
      proofPending: false,
      profileLive: false,
      profileShareUrl: null,
    });
  });

  it('uses the paid session total and the active subscription period, never list price', async () => {
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    Object.assign(mocks.session, { amount_total: 1725, currency: 'usd' });
    const subscription = mocks.session.subscription as {
      items: { data: Record<string, unknown>[] };
      cancel_at_period_end: boolean;
    };
    Object.assign(subscription.items.data[0]!, {
      current_period_end: 4070908800,
    });
    expect(await (await GET(request())).json()).toMatchObject({
      total: 1725,
      currency: 'usd',
      renewsAt: 4070908800,
    });
    subscription.cancel_at_period_end = true;
    expect(await (await GET(request())).json()).not.toHaveProperty('renewsAt');
  });

  it('keeps a buyer with a claimed profile on the normal path', async () => {
    const { GET } = await import('@/app/api/billing/checkout-session/route');

    const body = await (await GET(request())).json();
    expect(mocks.getCachedAuth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(body.needsProfile).toBe(false);
    expect(body.profileLive).toBe(true);
  });

  it('returns profileLive false for a private claimed page when validating session_id', async () => {
    mocks.profileRows = [
      { isClaimed: true, isPublic: false, username: 'privateartist' },
    ];
    const { GET } = await import('@/app/api/billing/checkout-session/route');

    const body = await (await GET(request())).json();
    expect(body.profileLive).toBe(false);
    expect(body.profileShareUrl).toBeNull();
    expect(body.plan).toBe('pro');
  });

  it('hands out a share link only for a live, claimed page', async () => {
    mocks.profileRows = [
      { isClaimed: true, isPublic: true, username: 'artist' },
    ];
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const live = await (await GET(request())).json();
    expect(live.profileShareUrl).toMatch(/\/artist$/);

    mocks.profileRows = [
      { isClaimed: true, isPublic: false, username: 'artist' },
    ];
    const priv = await (await GET(request())).json();
    expect(priv.profileShareUrl).toBeNull();

    mocks.profileRows = [
      { isClaimed: true, isPublic: true, username: 'artist' },
    ];
    mocks.proofPending = true;
    const pending = await (await GET(request())).json();
    expect(pending.profileShareUrl).toBeNull();
  });

  it('never reveals another user’s session', async () => {
    mocks.session = {
      ...mocks.session,
      metadata: { clerk_user_id: 'someone-else', plan: 'pro' },
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');

    const response = await GET(request());
    expect(response.status).toBe(404);
  });

  it('reports a private page waiting for proof and never records profile-live for it', async () => {
    mocks.proofPending = true;
    mocks.profileRows = [{ isClaimed: true, isPublic: false }];
    mocks.session = {
      ...mocks.session,
      metadata: {
        clerk_user_id: 'app-user-1',
        plan: 'pro',
        acquisition_id: '9b0c2f4e-1d2a-4c3b-8e5f-0a1b2c3d4e5f',
      },
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');

    const body = await (await GET(request())).json();
    expect(body.proofPending).toBe(true);
    // Paying never publishes: the "profile live" stage must not be recorded.
    expect(mocks.recordedStages).not.toContain('profile-live');
  });

  it('records profile-live for a public, proven page', async () => {
    mocks.session = {
      ...mocks.session,
      metadata: {
        clerk_user_id: 'app-user-1',
        plan: 'pro',
        acquisition_id: '9b0c2f4e-1d2a-4c3b-8e5f-0a1b2c3d4e5f',
      },
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    await GET(request());
    expect(mocks.recordedStages).toContain('profile-live');
    expect(mocks.proofPendingArgs).toEqual([['app-user-1', 'profile-1']]);
  });

  it('rejects unsettled async payment_status even when checkout status is complete', async () => {
    mocks.session = {
      ...mocks.session,
      status: 'complete',
      payment_status: 'unpaid',
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body).toEqual({
      status: 'pending',
      plan: null,
      priceId: 'price_pro',
    });
    expect(mocks.recordedStages).toEqual([]);
  });

  it('repairs a paid Free account and requires a new verified read before confirmation', async () => {
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    mocks.entitlement.isPro = false;
    mocks.billing.data = {
      ...mocks.billing.data!,
      userId: 'app-user-1',
      billingVersion: 7,
      isPro: false,
    };
    mocks.repair.mockResolvedValue({ success: true });
    const prices = await import('@/lib/stripe/config');
    const mapping = vi
      .spyOn(prices, 'getPlanFromPriceId')
      .mockReturnValue('pro');
    try {
      expect((await (await GET(request())).json()).status).toBe('pending');
      expect(mocks.repair).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          repairFreeAccount: { id: 'app-user-1', billingVersion: 7 },
          stripeCustomerId: 'cus_test',
          plan: 'pro',
          stripePriceId: 'price_pro',
          isPro: true,
        })
      );
      mocks.entitlement.isPro = true;
      mocks.billing.data.isPro = true;
      expect((await (await GET(request())).json()).status).toBe('confirmed');
      expect(mocks.repair).toHaveBeenCalledTimes(1);
    } finally {
      mapping.mockRestore();
    }
  });

  it('does not confirm a paid session when the current entitlement does not match', async () => {
    mocks.entitlement = {
      userId: 'app-user-1',
      plan: 'free',
      isPro: false,
      billingVerification: 'verified',
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body).toEqual({
      status: 'pending',
      paymentStatus: 'paid',
      plan: null,
      priceId: 'price_pro',
    });
    expect(mocks.recordedStages).toEqual([]);
  });

  it('does not confirm a paid session whose subscription id is not the current one', async () => {
    mocks.billing = {
      success: true,
      data: {
        stripeCustomerId: 'cus_test',
        stripeSubscriptionId: 'sub_old',
        stripePriceId: 'price_pro',
      },
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body.status).toBe('pending');
    expect(body.plan).toBeNull();
    expect(mocks.recordedStages).toEqual([]);
  });

  it('confirms a trialing entitlement when checkout required no payment', async () => {
    mocks.session = {
      ...mocks.session,
      payment_status: 'no_payment_required',
      subscription: {
        id: 'sub_test',
        status: 'trialing',
        customer: 'cus_test',
        items: { data: [{ price: { id: 'price_pro' } }] },
      },
    };
    mocks.entitlement = {
      userId: 'app-user-1',
      plan: 'trial',
      isPro: true,
      billingVerification: 'verified',
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body.status).toBe('confirmed');
    expect(body.paymentStatus).toBe('no_payment_required');
    expect(body.plan).toBe('trial');
  });

  it('leaves an expired checkout unconfirmed', async () => {
    mocks.session = {
      ...mocks.session,
      status: 'expired',
      payment_status: 'unpaid',
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body).toEqual({ status: 'unconfirmed', plan: null, priceId: null });
    expect(mocks.recordedStages).toEqual([]);
  });

  it('matches legacy clerkId session metadata for migrated Better Auth users', async () => {
    mocks.userId = 'ba-uuid-1';
    mocks.entitlement = { ...mocks.entitlement, userId: 'ba-uuid-1' };
    mocks.profileRows = [
      {
        clerkId: 'user_legacy_clerk_1',
        activeProfileId: 'profile-ba',
        isClaimed: true,
        isPublic: true,
        username: 'migratedartist',
      },
    ];
    mocks.session = {
      ...mocks.session,
      metadata: { clerk_user_id: 'user_legacy_clerk_1', plan: 'pro' },
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.plan).toBe('pro');
    expect(body.profileShareUrl).toMatch(/\/migratedartist$/);
  });

  it('surfaces open Stripe session status and valid Stripe checkoutUrl for recovery without activating a plan', async () => {
    mocks.session = {
      ...mocks.session,
      status: 'open',
      payment_status: 'unpaid',
      url: 'https://checkout.stripe.com/c/pay/cs_test_open_123',
    };
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (await GET(request())).json();
    expect(body).toEqual({
      status: 'unconfirmed',
      plan: null,
      priceId: null,
      sessionStatus: 'open',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_open_123',
    });
    expect(mocks.recordedStages).toEqual([]);
  });

  it('returns fresh buyer profile visibility and proofPending when session_id is omitted', async () => {
    mocks.proofPending = true;
    mocks.profileRows = [
      {
        activeProfileId: 'profile-1',
        isClaimed: true,
        isPublic: false,
        username: 'privateartist',
      },
    ];
    const { GET } = await import('@/app/api/billing/checkout-session/route');
    const body = await (
      await GET(
        new NextRequest('http://localhost/api/billing/checkout-session')
      )
    ).json();
    expect(body).toEqual({
      plan: null,
      priceId: null,
      needsProfile: false,
      proofPending: true,
      profileLive: false,
      profileShareUrl: null,
    });
  });
});
