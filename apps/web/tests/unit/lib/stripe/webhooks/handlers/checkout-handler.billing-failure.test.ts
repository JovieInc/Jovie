/**
 * Checkout Handler Tests
 *
 * Tests for the CheckoutSessionHandler which processes
 * checkout.session.completed webhook events.
 */

import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

// Hoisted mocks - must be defined before vi.mock calls
const {
  mockStripeSubscriptionsRetrieve,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockUpdateUserBillingStatus,
  mockGetPlanFromPriceId,
  mockCaptureCriticalError,
  mockLogFallback,
} = vi.hoisted(() => ({
  mockStripeSubscriptionsRetrieve: vi.fn(),
  mockGetUserIdFromStripeCustomer: vi.fn(),
  mockInvalidateBillingCache: vi.fn(),
  mockUpdateUserBillingStatus: vi.fn(),
  mockGetPlanFromPriceId: vi.fn(),
  mockCaptureCriticalError: vi.fn(),
  mockLogFallback: vi.fn(),
}));

// The duplicate-subscription guard has its own suite
// (checkout-handler.duplicate-subscription.test.ts).
vi.mock('@/lib/stripe/duplicate-subscription', () => ({
  cancelIfDuplicateSubscription: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    subscriptions: {
      retrieve: mockStripeSubscriptionsRetrieve,
    },
  },
}));

vi.mock('@/lib/stripe/webhooks/utils', () => ({
  getUserIdFromStripeCustomer: mockGetUserIdFromStripeCustomer,
  invalidateBillingCache: mockInvalidateBillingCache,
  isActiveSubscription: (status: Stripe.Subscription.Status) =>
    status === 'active' || status === 'trialing',
  getCustomerId: (customer: string | { id: string } | null) => {
    if (!customer) return null;
    if (typeof customer === 'string') return customer;
    return customer.id;
  },
}));

vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mockUpdateUserBillingStatus,
}));

vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: mockGetPlanFromPriceId,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: mockCaptureCriticalError,
  logFallback: mockLogFallback,
}));

import { CheckoutSessionHandler } from '@/lib/stripe/webhooks/handlers/checkout-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';

describe('checkout webhook billing persistence', () => {
  const handler = new CheckoutSessionHandler();

  it('fails closed when billing status persistence reports failure so Stripe retries', async () => {
    vi.clearAllMocks();
    mockGetPlanFromPriceId.mockReturnValue('standard');
    mockStripeSubscriptionsRetrieve.mockResolvedValue({
      id: 'sub_billing_fail',
      status: 'active',
      customer: 'cus_billing_fail',
      items: { data: [{ price: { id: 'price_pro' } }] },
    } as unknown as Stripe.Subscription);
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: false,
      error: 'injected billing write failure',
      appUserId: 'user_billing_fail',
    });
    const context: WebhookContext = {
      event: {
        id: 'evt_billing_fail',
        type: 'checkout.session.completed',
        created: 1,
        data: {
          object: {
            id: 'cs_billing_fail',
            customer: 'cus_billing_fail',
            subscription: 'sub_billing_fail',
            metadata: { clerk_user_id: 'user_billing_fail' },
          } as unknown as Stripe.Checkout.Session,
        },
      } as Stripe.Event,
      stripeEventId: 'evt_billing_fail',
      stripeEventTimestamp: new Date(),
    };
    await expect(handler.handle(context)).rejects.toThrow(
      'Failed to update billing status: injected billing write failure'
    );
  });
});
