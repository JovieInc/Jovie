import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

import { GET } from './route';

const mocks = vi.hoisted(() => ({
  getCurrentUserEntitlements: vi.fn(),
  retrieve: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: vi.fn().mockResolvedValue({ userId: 'app_user' }),
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        leftJoin: () => ({ where: () => ({ limit: async () => [] }) }),
      }),
    }),
  },
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn(),
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: mocks.getCurrentUserEntitlements,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: { retrieve: mocks.retrieve } } },
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: vi.fn(),
}));
vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  hasProofPendingProfile: vi.fn(),
}));

it('returns an uncached retryable 503 when Stripe cannot verify checkout', async () => {
  vi.useFakeTimers();
  const jitter = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    mocks.retrieve.mockRejectedValue(
      Object.assign(new Error('Stripe temporarily unavailable'), {
        statusCode: 503,
      })
    );
    const responsePromise = GET(
      new NextRequest(
        'http://localhost/api/billing/checkout-session?session_id=cs_test_1'
      )
    );
    await vi.runAllTimersAsync();
    const response = await responsePromise;

    expect(mocks.retrieve).toHaveBeenCalledTimes(3);
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('5');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: 'Billing service temporarily unavailable',
    });
    expect(mocks.getCurrentUserEntitlements).not.toHaveBeenCalled();
  } finally {
    jitter.mockRestore();
    vi.useRealTimers();
  }
});
