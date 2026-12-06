import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseSubscriptionHandler } from './base-handler';
import type { WebhookContext } from './types';

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  build: vi.fn(),
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  updateUserBillingStatus: mocks.update,
}));
vi.mock('@/lib/observability/build-info', () => ({
  getDeployedBuildInfo: mocks.build,
}));
vi.mock('@/lib/stripe/config', () => ({
  getPlanFromPriceId: () => 'pro',
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
}));

class Handler extends BaseSubscriptionHandler {
  readonly eventTypes = ['customer.subscription.updated'] as const;
  handle(context: WebhookContext) {
    return this.processSubscription({
      subscription: context.event.data.object as Stripe.Subscription,
      userId: 'app-owned-user',
      stripeEventId: context.stripeEventId,
      stripeEventTimestamp: context.stripeEventTimestamp,
      eventType: 'subscription_updated',
      paymentFacts: { webhookRuntime: { commitSha: 'untrusted-fact' } },
    });
  }
}

describe('webhook billing audit runtime identity', () => {
  const runtime = {
    commitSha: 'a'.repeat(40),
    environment: 'preview',
    deploymentId: 'dpl_observedRuntime',
    buildId: 'compiled-build',
    version: 'test',
    deployedAt: 1_700_000_000_000,
  };
  beforeEach(() => {
    mocks.update.mockReset().mockResolvedValue({
      success: true,
      appUserId: 'app-owned-user',
    });
    mocks.build.mockReset().mockResolvedValue(runtime);
  });

  it.each(['active', 'canceled'] as const)(
    'stamps the observed runtime on the atomic %s billing audit, after external facts',
    async status => {
      const context = {
        event: {
          data: {
            object: {
              id: 'sub_original',
              customer: 'cus_original',
              status,
              items: { data: [{ price: { id: 'price_pro' } }] },
              metadata: {},
            },
          },
        },
        stripeEventId: 'evt_provider_original',
        stripeEventTimestamp: new Date('2026-01-01T00:00:00Z'),
      } as WebhookContext;
      await new Handler().handle(context);
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          stripeEventId: context.stripeEventId,
          source: 'webhook',
          metadata: expect.objectContaining({ webhookRuntime: runtime }),
        })
      );
      expect(mocks.build).toHaveBeenCalledTimes(1);
    }
  );
});
