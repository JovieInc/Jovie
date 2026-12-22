import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  seen: new Set<string>(),
  redisHangs: false,
  ledgerSets: [] as Record<string, unknown>[],
  constructEvent: vi.fn(),
  processBilling: vi.fn(),
  merchCheckout: vi.fn(),
  dbUpdate: vi.fn(),
}));

vi.mock('@/lib/webhooks/recent-dispatch', () => ({
  hasRecentDispatch: async (scope: string, key: string) => {
    if (mocks.redisHangs) await new Promise(() => {});
    return mocks.seen.has(`${scope}|${key}`);
  },
  markRecentDispatch: async (scope: string, key: string) => {
    if (mocks.redisHangs) await new Promise(() => {});
    mocks.seen.add(`${scope}|${key}`);
  },
}));
vi.mock('@/lib/env-server', () => ({
  env: {
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    STRIPE_WEBHOOK_SECRET_MERCH: 'whsec_test',
    STRIPE_WEBHOOK_SECRET_TIPS: 'whsec_test',
    STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_test',
    STRIPE_SECRET_KEY: 'sk_test_mock',
  },
}));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { webhooks: { constructEvent: mocks.constructEvent } },
}));
vi.mock('@/lib/stripe/webhooks/process-event', () => ({
  processStripeWebhookEvent: mocks.processBilling,
}));
vi.mock('@/lib/merch/orders', () => ({
  handleMerchCheckoutCompleted: mocks.merchCheckout,
  handleMerchCheckoutPaymentFailed: vi.fn(),
  handleMerchChargeRefunded: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ db: { update: mocks.dbUpdate } }));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (operation: (tx: unknown) => unknown) =>
    operation({
      insert: () => ({
        values: () => ({
          onConflictDoNothing: () => ({
            returning: async () => [{ id: 'row_1' }],
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          mocks.ledgerSets.push(values);
          return {
            where: () => ({ returning: async () => [{ id: 'row_1' }] }),
          };
        },
      }),
    }),
}));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: vi.fn() }));

import { POST as billing } from '@/app/api/stripe/webhooks/route';
import { POST as connect } from '@/app/api/webhooks/stripe-connect/route';
import { POST as merch } from '@/app/api/webhooks/stripe-merch/route';
import { POST as tips } from '@/app/api/webhooks/stripe-tips/route';
import {
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS,
  STRIPE_WEBHOOK_REPEAT_CHECK_TIMEOUT_MS,
} from '@/lib/stripe/webhooks/ingress';
import { StripeReconciliationRequiredError } from '@/lib/stripe/webhooks/reconciliation';

const refundedCharge = {
  id: 'ch_1',
  payment_intent: 'pi_1',
  amount: 500,
  amount_refunded: 500,
  refunded: true,
};
const endpoints = [
  {
    name: 'billing',
    post: billing,
    type: 'checkout.session.completed',
    object: { id: 'cs_1' },
    work: mocks.processBilling,
  },
  {
    name: 'merch',
    post: merch,
    type: 'checkout.session.completed',
    object: { id: 'cs_1' },
    work: mocks.merchCheckout,
  },
  {
    name: 'tips',
    post: tips,
    type: 'charge.refunded',
    object: refundedCharge,
    work: mocks.dbUpdate,
  },
  {
    name: 'Connect',
    post: connect,
    type: 'account.updated',
    object: { id: 'acct_1' },
    work: mocks.dbUpdate,
  },
];
const leased = endpoints.slice(0, 2);

function deliver(endpoint: (typeof endpoints)[number], body = '{}') {
  mocks.constructEvent.mockReturnValue({
    id: 'evt_1',
    type: endpoint.type,
    created: 1_700_000_000,
    livemode: true,
    data: { object: endpoint.object },
  });
  return endpoint.post(
    new NextRequest('http://localhost/webhook', {
      method: 'POST',
      body,
      headers: { 'stripe-signature': 'sig_test' },
    })
  );
}

const leaseReleases = () =>
  mocks.ledgerSets.filter(
    values =>
      Object.keys(values).length === 1 && values.processingStartedAt === null
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.seen.clear();
  mocks.redisHangs = false;
  mocks.ledgerSets.length = 0;
  mocks.processBilling.mockReset().mockResolvedValue(undefined);
  mocks.merchCheckout.mockReset().mockResolvedValue(undefined);
  mocks.dbUpdate.mockReset().mockReturnValue({
    set: () => ({ where: () => ({ returning: async () => [{ id: 'x' }] }) }),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Stripe webhook limits', () => {
  it.each(endpoints)(
    '$name rejects an oversized body before verifying it',
    async endpoint => {
      const response = await deliver(
        endpoint,
        'x'.repeat(STRIPE_WEBHOOK_MAX_BODY_BYTES + 1)
      );

      expect(response.status).toBe(413);
      expect(mocks.constructEvent).not.toHaveBeenCalled();
      expect(endpoint.work).not.toHaveBeenCalled();
    }
  );

  it.each(endpoints)(
    '$name applies a new event once and acknowledges its repeat',
    async endpoint => {
      expect((await deliver(endpoint)).status).toBe(200);
      const repeat = await deliver(endpoint);

      expect(repeat.status).toBe(200);
      expect(await repeat.json()).toEqual({
        received: true,
        deduplicated: true,
      });
      expect(endpoint.work).toHaveBeenCalledTimes(1);
    }
  );

  it.each(endpoints)(
    '$name runs a failed event again when Stripe retries it',
    async endpoint => {
      endpoint.work.mockImplementationOnce(() => {
        throw new Error('database unavailable');
      });

      expect((await deliver(endpoint)).status).toBe(500);
      expect((await deliver(endpoint)).status).toBe(200);
      expect(endpoint.work).toHaveBeenCalledTimes(2);
    }
  );

  it.each(endpoints)(
    '$name still applies an event when Redis never answers',
    async endpoint => {
      vi.useFakeTimers();
      mocks.redisHangs = true;

      const pending = deliver(endpoint);
      await vi.advanceTimersByTimeAsync(
        2 * STRIPE_WEBHOOK_REPEAT_CHECK_TIMEOUT_MS
      );

      expect(await (await pending).json()).toEqual({ received: true });
      expect(endpoint.work).toHaveBeenCalledTimes(1);
    }
  );

  it('answers before the platform stops the function', () => {
    const root = resolve(__dirname, '../../../..');
    const vercel = JSON.parse(
      readFileSync(resolve(root, 'vercel.json'), 'utf8')
    );
    const routes = [
      'app/api/stripe/webhooks/route.ts',
      'app/api/webhooks/stripe-merch/route.ts',
      'app/api/webhooks/stripe-tips/route.ts',
    ];
    for (const route of routes) {
      const own = /export const maxDuration = (\d+)/.exec(
        readFileSync(resolve(root, route), 'utf8')
      )?.[1];
      const limitMs =
        Number(own ?? vercel.functions['app/api/**/*'].maxDuration) * 1000;
      expect(
        STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS +
          2 * STRIPE_WEBHOOK_REPEAT_CHECK_TIMEOUT_MS
      ).toBeLessThan(limitMs);
    }
  });

  it('does not let one endpoint silence another that gets the same event', async () => {
    for (const endpoint of endpoints) {
      endpoint.work.mockClear();
      const response = await deliver(endpoint);
      expect(await response.json()).toEqual({ received: true });
      expect(endpoint.work).toHaveBeenCalledTimes(1);
    }
  });

  it.each(leased)(
    '$name keeps its lease when a handler times out',
    async endpoint => {
      vi.useFakeTimers();
      endpoint.work.mockReturnValue(new Promise(() => {}));

      const pending = deliver(endpoint);
      await vi.advanceTimersByTimeAsync(STRIPE_WEBHOOK_PROCESSING_TIMEOUT_MS);

      expect((await pending).status).toBe(500);
      expect(leaseReleases()).toEqual([]);
      expect(mocks.seen.size).toBe(0);
    }
  );

  it.each(leased)(
    '$name releases its lease when a handler fails',
    async endpoint => {
      endpoint.work.mockRejectedValue(new Error('database unavailable'));

      expect((await deliver(endpoint)).status).toBe(500);
      expect(leaseReleases()).toHaveLength(1);
    }
  );

  it.each(leased)(
    '$name can still apply a redelivered event that needed reconciliation',
    async endpoint => {
      endpoint.work.mockRejectedValueOnce(
        new StripeReconciliationRequiredError(
          'unknown_price_id',
          'unmapped',
          {}
        )
      );

      expect(await (await deliver(endpoint)).json()).toEqual({
        received: true,
        reconciliation: 'needs_reconciliation',
      });
      expect(await (await deliver(endpoint)).json()).toEqual({
        received: true,
      });
      expect(endpoint.work).toHaveBeenCalledTimes(2);
    }
  );
});
