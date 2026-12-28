import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSubscriptionsList, mockCreatePortalSession, publicEnvMock } =
  vi.hoisted(() => ({
    mockSubscriptionsList: vi.fn(),
    mockCreatePortalSession: vi.fn(),
    publicEnvMock: {
      NEXT_PUBLIC_APP_URL: 'https://app.jov.ie' as string | undefined,
    },
  }));

vi.mock('@/lib/env-public', () => ({
  publicEnv: publicEnvMock,
}));

vi.mock('@/lib/stripe/client', () => ({
  createBillingPortalSession: mockCreatePortalSession,
  stripe: {
    subscriptions: {
      list: mockSubscriptionsList,
    },
  },
}));

vi.mock('@/lib/stripe/config', () => ({
  PRICE_MAPPINGS: {
    price_pro_monthly: {
      priceId: 'price_pro_monthly',
      plan: 'pro',
    },
    price_pro_yearly: {
      priceId: 'price_pro_yearly',
      plan: 'pro',
    },
    price_max_monthly: {
      priceId: 'price_max_monthly',
      plan: 'max',
    },
  },
}));

import {
  checkExistingPlanSubscription,
  getCheckoutErrorResponse,
} from '@/lib/stripe/checkout-helpers';

function sub(status: string, priceId: string) {
  return { status, items: { data: [{ price: { id: priceId } }] } };
}

describe('checkout-helpers', () => {
  describe('checkExistingPlanSubscription (double-subscription guard)', () => {
    beforeEach(() => {
      vi.clearAllMocks();
      publicEnvMock.NEXT_PUBLIC_APP_URL = 'https://app.jov.ie';
      mockCreatePortalSession.mockResolvedValue({
        id: 'bps_123',
        url: 'https://billing.stripe.com/portal',
      });
    });

    it('allows a fresh Pro checkout after a canceled and refunded Pro subscription', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [sub('canceled', 'price_pro_monthly')],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'pro');

      expect(result).toEqual({ alreadySubscribed: false });
      expect(mockCreatePortalSession).not.toHaveBeenCalled();
      expect(mockSubscriptionsList).toHaveBeenCalledWith({
        customer: 'cus_1',
        status: 'all',
        limit: 25,
      });
    });

    it('blocks checkout for an active founder discounted 100% forever', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [
          {
            ...sub('active', 'price_pro_monthly'),
            discounts: [
              { source: { coupon: { percent_off: 100, duration: 'forever' } } },
            ],
            latest_invoice: { amount_due: 0 },
          },
        ],
      });

      await expect(
        checkExistingPlanSubscription('cus_founder', 'pro')
      ).resolves.toMatchObject({
        alreadySubscribed: true,
        planChangeRequired: false,
      });
    });

    it('routes a same-plan active subscriber to the portal (manage current plan)', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [sub('active', 'price_pro_monthly')],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'pro');

      expect(result).toEqual({
        alreadySubscribed: true,
        planChangeRequired: false,
        portalSession: {
          id: 'bps_123',
          url: 'https://billing.stripe.com/portal',
        },
      });
      expect(mockCreatePortalSession).toHaveBeenCalledWith({
        customerId: 'cus_1',
        returnUrl: 'https://app.jov.ie/app/dashboard',
      });
    });

    it('does NOT create a second subscription when an active DIFFERENT-plan sub exists (Pro → Max)', async () => {
      // Regression for JOV-4196: a Pro subscriber checking out Max previously
      // fell through to a brand-new second subscription = double billing.
      mockSubscriptionsList.mockResolvedValue({
        data: [sub('active', 'price_pro_monthly')],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'max');

      expect(result).toMatchObject({
        alreadySubscribed: true,
        planChangeRequired: true,
      });
      expect(mockCreatePortalSession).toHaveBeenCalledTimes(1);
    });

    it('treats trialing/past_due/unpaid as active blockers', async () => {
      for (const status of ['trialing', 'past_due', 'unpaid']) {
        mockSubscriptionsList.mockResolvedValue({
          data: [sub(status, 'price_pro_monthly')],
        });
        const result = await checkExistingPlanSubscription('cus_1', 'max');
        expect(result).toMatchObject({ alreadySubscribed: true });
      }
    });

    it('same-plan wins when any active subscription matches (not every)', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [
          sub('active', 'price_pro_monthly'),
          sub('active', 'price_max_monthly'),
        ],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'pro');

      expect(result).toMatchObject({
        alreadySubscribed: true,
        planChangeRequired: false,
      });
    });

    it('same-plan wins when any item matches among mixed subscription items', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [
          {
            status: 'active',
            items: {
              data: [
                { price: { id: 'price_other' } },
                { price: { id: 'price_pro_monthly' } },
              ],
            },
          },
        ],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'pro');

      expect(result).toMatchObject({
        alreadySubscribed: true,
        planChangeRequired: false,
      });
    });

    it('skips items without a price object when matching plan prices', async () => {
      mockSubscriptionsList.mockResolvedValue({
        data: [
          {
            status: 'active',
            items: {
              data: [{ price: null }, { price: { id: 'price_pro_monthly' } }],
            },
          },
        ],
      });

      const result = await checkExistingPlanSubscription('cus_1', 'pro');

      expect(result).toMatchObject({
        alreadySubscribed: true,
        planChangeRequired: false,
      });
    });

    it('falls back to localhost when NEXT_PUBLIC_APP_URL is unset', async () => {
      publicEnvMock.NEXT_PUBLIC_APP_URL = undefined;
      mockSubscriptionsList.mockResolvedValue({
        data: [sub('active', 'price_pro_monthly')],
      });

      await checkExistingPlanSubscription('cus_1', 'pro');

      expect(mockCreatePortalSession).toHaveBeenCalledWith({
        customerId: 'cus_1',
        returnUrl: 'http://localhost:3000/app/dashboard',
      });
    });
  });

  describe('getCheckoutErrorResponse', () => {
    it('should return customer error for customer-related messages', () => {
      const error = new Error('Failed to create customer');
      const result = getCheckoutErrorResponse(error);
      expect(result).not.toBeNull();
      expect(result!.message).toBe('Customer setup failed');
      expect(result!.status).toBe(500);
    });

    it('should return price error for price-related messages', () => {
      const error = new Error('Invalid price ID');
      const result = getCheckoutErrorResponse(error);
      expect(result).not.toBeNull();
      expect(result!.message).toBe('Invalid pricing configuration');
      expect(result!.status).toBe(400);
    });

    it('should return null for unknown error messages', () => {
      const error = new Error('Something completely unexpected');
      const result = getCheckoutErrorResponse(error);
      expect(result).toBeNull();
    });

    it('should match on partial keyword in error message', () => {
      const error = new Error('The customer could not be found');
      const result = getCheckoutErrorResponse(error);
      expect(result).not.toBeNull();
      expect(result!.status).toBe(500);
    });
  });
});
