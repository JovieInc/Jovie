import { existsSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  eq: vi.fn(),
  flag: vi.fn(),
  rateLimit: vi.fn(),
  retrieve: vi.fn(),
  create: vi.fn(),
}));

vi.mock('drizzle-orm', () => ({ eq: mocks.eq }));
vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'id',
    displayName: 'displayName',
    username: 'username',
    usernameNormalized: 'usernameNormalized',
    isPublic: 'isPublic',
    stripeAccountId: 'stripeAccountId',
    stripePayoutsEnabled: 'stripePayoutsEnabled',
  },
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: () => mocks.select() }),
      }),
    }),
  },
}));
vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: mocks.flag }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: () => '127.0.0.1',
  tipCheckoutLimiter: { limit: mocks.rateLimit },
  createRateLimitHeaders: () => ({}),
  rateLimitDenialStatus: (result: { unavailable?: boolean }) =>
    result.unavailable === true ? 503 : 429,
  rateLimitDenialMessage: (
    result: { unavailable?: boolean },
    exhaustedMessage: string,
    unavailableMessage: string
  ) => (result.unavailable === true ? unavailableMessage : exhaustedMessage),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    accounts: { retrieve: mocks.retrieve },
    checkout: { sessions: { create: mocks.create } },
  },
}));
vi.mock('@/lib/env-public', () => ({
  publicEnv: { NEXT_PUBLIC_PROFILE_URL: 'https://jov.ie' },
}));
vi.mock('@/lib/env-server', () => ({
  env: { TIP_PLATFORM_FEE_PERCENT: undefined },
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const { GET, POST } = await import('./route');
const profileId = '123e4567-e89b-12d3-a456-426614174000';
const publicProfile = {
  id: profileId,
  displayName: 'Artist',
  username: 'ArTiSt',
  usernameNormalized: 'artist',
  isPublic: true,
  stripeAccountId: 'acct_123',
  stripePayoutsEnabled: true,
};

function request(method: 'GET' | 'POST', body?: unknown) {
  return new NextRequest(
    `https://jov.ie/api/tips/create-checkout?profileId=${profileId}`,
    method === 'POST' ? { method, body: JSON.stringify(body) } : { method }
  );
}

describe('/api/tips/create-checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.select.mockResolvedValue([publicProfile]);
    mocks.flag.mockResolvedValue(true);
    mocks.rateLimit.mockResolvedValue({ success: true });
    mocks.retrieve.mockResolvedValue({
      charges_enabled: true,
      payouts_enabled: true,
      requirements: { currently_due: [] },
    });
    mocks.create.mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    });
  });

  it('shows Stripe only for a public connected recipient with payouts enabled', async () => {
    expect(await (await GET(request('GET'))).json()).toEqual({
      available: true,
      profileId,
    });
    mocks.flag.mockResolvedValue(false);
    expect(await (await GET(request('GET'))).json()).toEqual({
      available: false,
    });
    mocks.flag.mockResolvedValue(true);
    mocks.select.mockResolvedValue([
      { ...publicProfile, stripePayoutsEnabled: false },
    ]);
    expect(await (await GET(request('GET'))).json()).toEqual({
      available: false,
    });
  });

  it('resolves an eligible public artist by handle for the mobile Pay drawer', async () => {
    const response = await GET(
      new NextRequest('https://jov.ie/api/tips/create-checkout?handle=ARTist')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: true, profileId });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(mocks.eq).toHaveBeenCalledWith(
      'usernameNormalized',
      publicProfile.usernameNormalized
    );
  });

  it('refuses checkout when the creator cannot receive the payment', async () => {
    mocks.select.mockResolvedValue([
      { ...publicProfile, stripeAccountId: null },
    ]);
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses checkout when Stripe Connect is disabled', async () => {
    mocks.flag.mockResolvedValue(false);
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(409);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses checkout when the creator is missing payout readiness', async () => {
    mocks.select.mockResolvedValue([
      { ...publicProfile, stripePayoutsEnabled: false },
    ]);
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(409);
    expect(mocks.retrieve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses a mismatched handle before creating a session', async () => {
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'different-artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses checkout if Stripe reports the account is no longer ready', async () => {
    mocks.retrieve.mockResolvedValue({
      charges_enabled: false,
      payouts_enabled: true,
      requirements: { currently_due: [] },
    });
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses checkout while the Stripe account has pending requirements', async () => {
    mocks.retrieve.mockResolvedValue({
      charges_enabled: true,
      payouts_enabled: true,
      requirements: { currently_due: ['individual.verification.document'] },
    });
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('returns to an implemented confirmation route and preserves the cancellation alias', async () => {
    const response = await POST(
      request('POST', { profileId, handle: 'artist', amountCents: 1000 })
    );
    expect(response.status).toBe(200);
    const params = mocks.create.mock.calls[0][0];
    const success = new URL(params.success_url);
    expect(success.pathname).toBe('/artist/tip/thank-you');
    expect(success.searchParams.get('session_id')).toBe(
      '{CHECKOUT_SESSION_ID}'
    );
    expect(
      existsSync(path.resolve('app/[username]/tip/thank-you/page.tsx'))
    ).toBe(true);
    expect(params.cancel_url).toBe('https://jov.ie/artist/tip');
    expect(params.metadata).toMatchObject({
      profile_id: profileId,
      handle: 'artist',
      source: 'tip_checkout',
    });
  });

  it('rate limits before reading the request body', async () => {
    mocks.rateLimit.mockResolvedValue({
      success: false,
      limit: 10,
      remaining: 0,
      reset: new Date(Date.now() + 60000),
    });
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(429);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('routes the tip to the verified creator and retains the configured fee', async () => {
    const response = await POST(
      request('POST', {
        profileId,
        handle: 'artist',
        amountCents: 1000,
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
      sessionId: 'cs_test_123',
    });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_intent_data: expect.objectContaining({
          transfer_data: { destination: 'acct_123' },
          application_fee_amount: 30,
        }),
      }),
      { idempotencyKey: expect.stringMatching(/^tip-checkout:/) }
    );
  });

  it('reuses a Stripe key for a retried attempt and separates distinct tips', async () => {
    const payload = {
      profileId,
      handle: 'artist',
      amountCents: 1000,
      attemptId: profileId,
    };
    await POST(request('POST', payload));
    await POST(request('POST', payload));
    await POST(request('POST', { ...payload, amountCents: 2000 }));
    await POST(request('POST', { ...payload, attemptId: undefined }));

    const keys = mocks.create.mock.calls.map(
      ([, options]) => options.idempotencyKey
    );
    expect(keys[0]).toBe(keys[1]);
    expect(new Set(keys).size).toBe(3);
  });
});
