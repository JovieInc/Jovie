/**
 * C(pay) mutation survivor kills for SubscriptionHandler.
 * Targets dense clusters ~L153–202 (created skip / upgrade gate / cache / post
 * effects) and ~L446–465 (livemode + ownerNotFound context).
 * Kept separate from @critical suites so size-500 growth stays bounded.
 * Production sources unchanged.
 */

vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-kill',
    deduplicated: false,
  })),
  trackServerEventTx: vi.fn(async () => ({
    ok: true as const,
    eventId: 'server-event-kill',
    deduplicated: false,
  })),
}));

import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import type { SubscriptionHandler } from '@/lib/stripe/webhooks/handlers/subscription-handler';
import type { WebhookContext } from '@/lib/stripe/webhooks/types';
import {
  createSubscriptionContext,
  mockAdmitPaidUser,
  mockCaptureCriticalError,
  mockGetPlanFromPriceId,
  mockGetUserIdFromStripeCustomer,
  mockInvalidateBillingCache,
  mockNotifySlackCancellation,
  mockNotifySlackUpgrade,
  mockUpdateUserBillingStatus,
  setupDefaultMocks,
} from './subscription-handler.test-utils';

const PRICE_ITEM = {
  data: [{ price: { id: 'price_pro_monthly' } }],
} as Stripe.Subscription['items'];

function createdCtx(
  subscriptionOverrides: Partial<Stripe.Subscription> = {},
  eventOverrides: Partial<Stripe.Event> = {}
): WebhookContext {
  const context = createSubscriptionContext('customer.subscription.created', {
    id: 'sub_kill_created',
    status: 'active',
    customer: 'cus_kill',
    metadata: { clerk_user_id: 'user_kill' },
    items: PRICE_ITEM,
    ...subscriptionOverrides,
  });
  Object.assign(context.event, eventOverrides);
  return context;
}

function updatedCtx(
  subscriptionOverrides: Partial<Stripe.Subscription> = {},
  eventOverrides: Partial<Stripe.Event> = {}
): WebhookContext {
  const context = createSubscriptionContext('customer.subscription.updated', {
    id: 'sub_kill_updated',
    status: 'active',
    customer: 'cus_kill',
    metadata: { clerk_user_id: 'user_kill' },
    items: PRICE_ITEM,
    ...subscriptionOverrides,
  });
  Object.assign(context.event, eventOverrides);
  return context;
}

describe('SubscriptionHandler survivor kills', () => {
  let handler: SubscriptionHandler;

  beforeEach(async () => {
    vi.clearAllMocks();
    const { SubscriptionHandler: SubscriptionHandlerClass } = await import(
      '@/lib/stripe/webhooks/handlers/subscription-handler'
    );
    handler = new SubscriptionHandlerClass();
    setupDefaultMocks();
    mockGetPlanFromPriceId.mockReturnValue('standard');
  });

  describe('created incomplete / upgrade-notify / cache cluster', () => {
    it('skips incomplete_expired on created with the exact status reason', async () => {
      const result = await handler.handle(
        createdCtx({ status: 'incomplete_expired' })
      );

      expect(result).toEqual({
        success: true,
        skipped: true,
        reason: 'subscription_created_with_status_incomplete_expired',
      });
      expect(mockUpdateUserBillingStatus).not.toHaveBeenCalled();
      expect(mockNotifySlackUpgrade).not.toHaveBeenCalled();
      expect(mockInvalidateBillingCache).not.toHaveBeenCalled();
    });

    it('notifies Slack upgrade only when created is active, not skipped, and planned', async () => {
      await handler.handle(createdCtx({ status: 'active' }));

      expect(mockNotifySlackUpgrade).toHaveBeenCalledTimes(1);
      expect(mockNotifySlackUpgrade).toHaveBeenCalledWith(
        'A user',
        getPlanDisplayName('standard')
      );
    });

    it('does not notify Slack upgrade when billing sync marks the created event skipped', async () => {
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        skipped: true,
        skipReason: 'duplicate_event',
        appUserId: 'app_user_dup',
      });

      await handler.handle(createdCtx({ status: 'active' }));

      expect(mockNotifySlackUpgrade).not.toHaveBeenCalled();
      // duplicate_event still completes idempotent post effects while active
      expect(mockAdmitPaidUser).toHaveBeenCalledWith({
        appUserId: 'app_user_dup',
        cacheKeys: ['user_kill'],
      });
    });

    it('fails closed with exact text when active created omits appUserId', async () => {
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: undefined,
      });

      await expect(
        handler.handle(createdCtx({ status: 'active' }))
      ).rejects.toThrow('Billing update omitted canonical app user ID');
      expect(mockNotifySlackUpgrade).not.toHaveBeenCalled();
    });

    it('invalidates cache with clerk userId when inactive update omits appUserId', async () => {
      mockUpdateUserBillingStatus.mockResolvedValue({
        success: true,
        appUserId: undefined,
      });

      await handler.handle(updatedCtx({ status: 'past_due' }));

      expect(mockInvalidateBillingCache).toHaveBeenCalledExactlyOnceWith(
        'user_kill'
      );
      expect(mockAdmitPaidUser).not.toHaveBeenCalled();
      expect(mockNotifySlackCancellation).toHaveBeenCalled();
    });

    it('does not run active post effects when an update leaves the sub inactive', async () => {
      await handler.handle(updatedCtx({ status: 'canceled' }));

      expect(mockAdmitPaidUser).not.toHaveBeenCalled();
      expect(mockNotifySlackCancellation).toHaveBeenCalledTimes(1);
      expect(mockInvalidateBillingCache).toHaveBeenCalledWith('app_user_test');
    });
  });

  describe('livemode + ownerNotFound extractUserId cluster', () => {
    beforeEach(() => {
      mockGetUserIdFromStripeCustomer.mockResolvedValue(null);
    });

    it('pages live-mode missing identity with exact Error text and created title', async () => {
      await expect(
        handler.handle(
          createdCtx({
            status: 'active',
            livemode: true,
            metadata: {},
            customer: 'cus_live_missing',
            id: 'sub_live_missing',
          })
        )
      ).rejects.toMatchObject({
        name: 'StripeReconciliationRequiredError',
        reason: 'owner_not_found',
        message: 'Missing user ID in subscription',
        context: {
          customerId: 'cus_live_missing',
          subscriptionId: 'sub_live_missing',
          subscriptionStatus: 'active',
        },
      });

      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Cannot identify user for subscription creation',
        expect.objectContaining({
          message: 'Missing user ID in subscription',
        }),
        expect.objectContaining({
          route: '/api/stripe/webhooks',
          event: 'customer.subscription.created',
        })
      );
    });

    it('does not page test-mode orphans and still carries ownerNotFound context', async () => {
      await expect(
        handler.handle(
          updatedCtx({
            status: 'past_due',
            livemode: false,
            metadata: {},
            customer: 'cus_test_orphan',
            id: 'sub_test_orphan',
          })
        )
      ).rejects.toMatchObject({
        name: 'StripeReconciliationRequiredError',
        reason: 'owner_not_found',
        message: 'Missing user ID in subscription',
        context: {
          customerId: 'cus_test_orphan',
          subscriptionId: 'sub_test_orphan',
          subscriptionStatus: 'past_due',
        },
      });

      expect(mockCaptureCriticalError).not.toHaveBeenCalled();
    });

    it('pages deleted missing identity with the deletion-specific title', async () => {
      await expect(
        handler.handle(
          createSubscriptionContext('customer.subscription.deleted', {
            id: 'sub_del_missing',
            status: 'canceled',
            livemode: true,
            customer: 'cus_del_missing',
            metadata: {},
          })
        )
      ).rejects.toMatchObject({
        message: 'Missing user ID in subscription',
        context: expect.objectContaining({
          customerId: 'cus_del_missing',
          subscriptionId: 'sub_del_missing',
          subscriptionStatus: 'canceled',
        }),
      });

      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Cannot identify user for subscription deletion',
        expect.objectContaining({
          message: 'Missing user ID in subscription',
        }),
        expect.objectContaining({
          event: 'customer.subscription.deleted',
        })
      );
    });

    it('pages updated missing identity with the update-specific title', async () => {
      await expect(
        handler.handle(
          updatedCtx({
            livemode: true,
            metadata: {},
            customer: 'cus_upd_missing',
            id: 'sub_upd_missing',
          })
        )
      ).rejects.toMatchObject({
        message: 'Missing user ID in subscription',
      });

      expect(mockCaptureCriticalError).toHaveBeenCalledWith(
        'Cannot identify user for subscription update',
        expect.objectContaining({
          message: 'Missing user ID in subscription',
        }),
        expect.objectContaining({
          event: 'customer.subscription.updated',
        })
      );
    });
  });
});
