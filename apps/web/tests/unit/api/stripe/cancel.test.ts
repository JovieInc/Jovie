import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuth = vi.hoisted(() => vi.fn());
const mockCancelSubscription = vi.hoisted(() => vi.fn());
const mockGetUserBillingInfo = vi.hoisted(() => vi.fn());
const mockCaptureCriticalError = vi.hoisted(() => vi.fn());
const mockLoggerError = vi.hoisted(() => vi.fn());
const mockLoggerInfo = vi.hoisted(() => vi.fn());
const mockScheduleOthers = vi.hoisted(() => vi.fn());

vi.mock('@/lib/stripe/subscription-cancel', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/stripe/subscription-cancel')
  >()),
  scheduleOtherSubscriptionsCancel: mockScheduleOthers,
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockAuth,
  getOptionalAuth: mockAuth,
  getCachedSessionTokenAuth: mockAuth,
}));

vi.mock('@/lib/stripe/client', () => ({
  cancelSubscription: mockCancelSubscription,
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: mockGetUserBillingInfo,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: mockLoggerError,
    info: mockLoggerInfo,
  },
}));

// Cold-import + module reset between cases is slow on this route;
// give the suite enough headroom on a chilly machine.
describe('POST /api/stripe/cancel', { timeout: 15000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockScheduleOthers.mockResolvedValue([]);
  });

  it('exports nodejs runtime and rejects GET with 405 no-store', async () => {
    const { GET, runtime } = await import('@/app/api/stripe/cancel/route');

    expect(runtime).toBe('nodejs');

    const response = GET();
    const data = await response.json();

    expect(response.status).toBe(405);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'Method not allowed' });
  });

  it('returns 401 when unauthenticated using a fresh session check', async () => {
    mockAuth.mockResolvedValueOnce({ userId: null });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(mockAuth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(mockGetUserBillingInfo).not.toHaveBeenCalled();
    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'Unauthorized' });
  });

  it('returns 500 when billing lookup reports success=false even with data present', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: false,
      data: { stripeSubscriptionId: 'sub_123', isPro: true },
      error: 'db_unavailable',
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(mockCancelSubscription).not.toHaveBeenCalled();
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Failed to get user billing info for cancellation:',
      'db_unavailable'
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'Failed to retrieve billing information' });
  });

  it('returns 500 when billing lookup succeeds with null data', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: null,
      error: 'missing_billing_row',
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(mockCancelSubscription).not.toHaveBeenCalled();
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Failed to get user billing info for cancellation:',
      'missing_billing_row'
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'Failed to retrieve billing information' });
  });

  it('returns 400 when user is not Pro even if stripeSubscriptionId exists', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: { stripeSubscriptionId: 'sub_123', isPro: false },
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(mockCancelSubscription).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'No active subscription to cancel' });
  });

  it('returns 400 when user is Pro but stripeSubscriptionId is missing', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: { stripeSubscriptionId: null, isPro: true },
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(mockCancelSubscription).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'No active subscription to cancel' });
  });

  it('schedules cancellation at period end and prefers cancel_at over period end fields (JOV-2180)', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: {
        stripeSubscriptionId: 'sub_123',
        isPro: true,
      },
    });
    // 2026-06-15T00:00:00Z in seconds
    const cancelAtSeconds = 1781481600;
    const otherPeriodEndSeconds = 1789999999;
    mockCancelSubscription.mockResolvedValue({
      id: 'sub_123',
      status: 'active',
      cancel_at_period_end: true,
      cancel_at: cancelAtSeconds,
      current_period_end: otherPeriodEndSeconds,
      items: {
        data: [{ id: 'si_123', current_period_end: otherPeriodEndSeconds + 1 }],
      },
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    const expectedIso = new Date(cancelAtSeconds * 1000).toISOString();
    expect(mockAuth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mockCancelSubscription).toHaveBeenCalledWith('sub_123');
    expect(mockLoggerInfo).toHaveBeenCalledWith(
      'Subscription scheduled to cancel at period end',
      {
        userId: 'user_123',
        subscriptionId: 'sub_123',
        status: 'active',
        cancelAtPeriodEnd: true,
        cancelAt: expectedIso,
      }
    );
    expect(data).toEqual({
      success: true,
      status: 'active',
      cancelAtPeriodEnd: true,
      cancelAt: expectedIso,
    });
  });

  it('falls back to top-level current_period_end when cancel_at is missing', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: {
        stripeSubscriptionId: 'sub_123',
        isPro: true,
      },
    });
    const periodEndSeconds = 1781481600;
    const itemPeriodEndSeconds = 1789999999;
    mockCancelSubscription.mockResolvedValue({
      id: 'sub_123',
      status: 'active',
      cancel_at_period_end: true,
      // cancel_at intentionally null — Stripe sometimes omits it on the
      // initial update; current_period_end is the source of truth.
      cancel_at: null,
      current_period_end: periodEndSeconds,
      items: {
        data: [{ id: 'si_123', current_period_end: itemPeriodEndSeconds }],
      },
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.cancelAtPeriodEnd).toBe(true);
    expect(data.cancelAt).toBe(new Date(periodEndSeconds * 1000).toISOString());
  });

  it('falls back to items.data[0].current_period_end under Stripe dahlia when cancel_at and top-level current_period_end are absent', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: {
        stripeSubscriptionId: 'sub_123',
        isPro: true,
      },
    });
    const periodEndSeconds = 1781481600;
    mockCancelSubscription.mockResolvedValue({
      id: 'sub_123',
      status: 'active',
      cancel_at_period_end: true,
      cancel_at: null,
      items: {
        data: [{ id: 'si_123', current_period_end: periodEndSeconds }],
      },
    });

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.cancelAt).toBe(new Date(periodEndSeconds * 1000).toISOString());
  });

  it.each([
    [
      'Stripe declines scheduling despite a period end',
      { cancel_at_period_end: false, current_period_end: 1781481600 },
    ],
    ['Stripe returns an invalid timestamp', { cancel_at: 0 }],
    ['items is undefined', { cancel_at: null }],
    ['items.data is undefined', { cancel_at: null, items: {} }],
    ['items.data is empty', { cancel_at: null, items: { data: [] } }],
    [
      'item current_period_end is not a number',
      {
        cancel_at: null,
        items: { data: [{ id: 'si_123', current_period_end: 'invalid' }] },
      },
    ],
  ])(
    'rejects an unconfirmed cancellation when %s',
    async (_label, subscriptionOverrides) => {
      mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
      mockGetUserBillingInfo.mockResolvedValueOnce({
        success: true,
        data: {
          stripeSubscriptionId: 'sub_123',
          isPro: true,
        },
      });
      mockCancelSubscription.mockResolvedValue({
        id: 'sub_123',
        status: 'active',
        cancel_at_period_end: true,
        ...subscriptionOverrides,
      });

      const { POST } = await import('@/app/api/stripe/cancel/route');

      const response = await POST();
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data).toEqual({ error: 'Failed to cancel subscription' });
      expect(mockCaptureCriticalError).toHaveBeenCalledOnce();
      expect(mockLoggerInfo).not.toHaveBeenCalled();
    }
  );

  it('captures critical error with user and subscription context when cancellation fails', async () => {
    mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
    mockGetUserBillingInfo.mockResolvedValueOnce({
      success: true,
      data: {
        stripeSubscriptionId: 'sub_123',
        isPro: true,
      },
    });
    const cancellationError = new Error('Stripe cancellation failed');
    mockCancelSubscription.mockRejectedValue(cancellationError);

    const { POST } = await import('@/app/api/stripe/cancel/route');

    const response = await POST();
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(data).toEqual({ error: 'Failed to cancel subscription' });
    expect(mockLoggerError).toHaveBeenCalledWith(
      'Error cancelling subscription:',
      cancellationError
    );
    expect(mockCaptureCriticalError).toHaveBeenCalledWith(
      'Stripe subscription cancellation failed',
      cancellationError,
      {
        route: '/api/stripe/cancel',
        userId: 'user_123',
        subscriptionId: 'sub_123',
      }
    );
  });
  describe('a customer with a second live subscription (billing-lifecycle TLA-ts model)', () => {
    function billingWithCustomer() {
      mockAuth.mockResolvedValueOnce({ userId: 'user_123' });
      mockGetUserBillingInfo.mockResolvedValueOnce({
        success: true,
        data: {
          stripeSubscriptionId: 'sub_123',
          stripeCustomerId: 'cus_123',
          isPro: true,
        },
      });
      mockCancelSubscription.mockResolvedValue({
        id: 'sub_123',
        status: 'active',
        cancel_at_period_end: true,
        cancel_at: 1781481600,
      });
    }

    it('schedules every other live subscription of the customer to end too', async () => {
      billingWithCustomer();
      mockScheduleOthers.mockResolvedValueOnce(['sub_racer']);
      const { POST } = await import('@/app/api/stripe/cancel/route');

      const response = await POST();

      expect(response.status).toBe(200);
      expect(mockCancelSubscription).toHaveBeenCalledWith('sub_123');
      expect(mockScheduleOthers).toHaveBeenCalledWith('cus_123', 'sub_123');
    });

    it('fails loudly so the user can retry when another subscription cannot be ended', async () => {
      billingWithCustomer();
      mockScheduleOthers.mockRejectedValueOnce(new Error('stripe timeout'));
      const { POST } = await import('@/app/api/stripe/cancel/route');

      const response = await POST();

      expect(response.status).toBe(500);
      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Stripe subscription cancellation failed',
        expect.any(Error),
        expect.objectContaining({ subscriptionId: 'sub_123' })
      );
    });
  });
});
