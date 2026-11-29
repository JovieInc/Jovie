/**
 * JOV-14727: a verified subscription event whose user does not exist in this
 * database used to throw a plain Error. The route answered 500, Stripe retried
 * until it gave up, and the stored row stayed processed_at NULL forever. The
 * handler must instead raise a reconciliation error the route can flag
 * (livemode) or close as a test-mode orphan.
 */
vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  })),
  trackServerEventTx: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-1',
    deduplicated: false,
  })),
}));

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubscriptionHandler } from '@/lib/stripe/webhooks/handlers/subscription-handler';
import {
  createSubscriptionContext,
  mockCaptureCriticalError,
  mockGetUserIdFromStripeCustomer,
  mockUpdateUserBillingStatus,
  setupDefaultMocks,
} from './subscription-handler.test-utils';

const USER_NOT_FOUND = {
  success: false,
  error: 'User not found',
  userNotFound: true,
} as const;

describe('@critical SubscriptionHandler - owner not found in this database', () => {
  let handler: SubscriptionHandler;

  beforeEach(async () => {
    vi.clearAllMocks();
    const { SubscriptionHandler: SubscriptionHandlerClass } = await import(
      '@/lib/stripe/webhooks/handlers/subscription-handler'
    );
    handler = new SubscriptionHandlerClass();
    setupDefaultMocks();
  });

  it.each([
    ['customer.subscription.created', 'active'],
    ['customer.subscription.updated', 'active'],
    ['customer.subscription.updated', 'canceled'],
    ['customer.subscription.deleted', 'canceled'],
  ] as const)(
    '%s (%s) raises owner_not_found instead of a retryable failure',
    async (eventType, status) => {
      mockUpdateUserBillingStatus.mockResolvedValue(USER_NOT_FOUND);

      await expect(
        handler.handle(createSubscriptionContext(eventType, { status }))
      ).rejects.toMatchObject({
        name: 'StripeReconciliationRequiredError',
        reason: 'owner_not_found',
      });
      // The route decides how to alert (flag live, close test mode); the
      // handler must not page a critical "failed to update" for it.
      expect(mockCaptureCriticalError).not.toHaveBeenCalled();
    }
  );

  it('keeps a transient billing read failure retryable', async () => {
    mockUpdateUserBillingStatus.mockResolvedValue({
      success: false,
      error: 'Failed to retrieve billing data',
    });

    const failure = handler.handle(
      createSubscriptionContext('customer.subscription.deleted', {
        status: 'canceled',
      })
    );
    await expect(failure).rejects.toThrow(
      'Failed to downgrade user: Failed to retrieve billing data'
    );
    await expect(failure).rejects.not.toMatchObject({
      name: 'StripeReconciliationRequiredError',
    });
  });

  it('does not page for a test-mode subscription with no identifiable user', async () => {
    mockGetUserIdFromStripeCustomer.mockResolvedValue(null);

    await expect(
      handler.handle(
        createSubscriptionContext('customer.subscription.deleted', {
          status: 'canceled',
          livemode: false,
          metadata: {},
        })
      )
    ).rejects.toMatchObject({
      name: 'StripeReconciliationRequiredError',
      reason: 'owner_not_found',
      message: 'Missing user ID in subscription',
    });
    expect(mockCaptureCriticalError).not.toHaveBeenCalled();
  });
});
