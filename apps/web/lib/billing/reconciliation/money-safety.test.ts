import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkActiveRefunds,
  checkPriceMappingCollisions,
  checkWebhookCoverage,
} from './money-safety';

const mocks = vi.hoisted(() => ({
  collisions: new Set<string>(),
  alert: vi.fn(),
  receipt: vi.fn(),
  origin: 'https://billing.example.org',
}));
vi.mock('@/lib/stripe/config', () => ({
  PRICE_MAPPING_COLLISIONS: mocks.collisions,
}));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: mocks.alert }));
vi.mock('@/lib/env-public', () => ({
  publicEnv: {
    get NEXT_PUBLIC_APP_URL() {
      return mocks.origin;
    },
  },
}));
vi.mock('@/lib/stripe/webhooks/registry', () => ({
  getRegisteredEventTypes: () => [
    'charge.refunded',
    'refund.failed',
    'customer.subscription.created',
  ],
}));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (fn: Function) =>
    fn({
      insert: () => ({
        values: (row: unknown) => ({
          onConflictDoNothing: () => ({ returning: () => mocks.receipt(row) }),
        }),
      }),
    }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.collisions.clear();
  mocks.origin = 'https://billing.example.org';
  mocks.receipt.mockResolvedValue([{}]);
});
it('reports all ambiguous prices in one daily alert without identifiers', async () => {
  await checkPriceMappingCollisions();
  expect(mocks.alert).not.toHaveBeenCalled();
  mocks.collisions.add('first');
  mocks.collisions.add('second');
  await checkPriceMappingCollisions();
  expect(mocks.alert).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining('active and legacy'),
    expect.any(Error),
    { job: 'billing-reconciliation', count: 2 }
  );
});

describe('webhook coverage', () => {
  const endpoint = {
    status: 'enabled',
    url: 'https://billing.example.org/api/stripe/webhooks',
    enabled_events: ['*'],
  };
  function check(...rows: unknown[]) {
    return checkWebhookCoverage({
      webhookEndpoints: {
        async *list() {
          yield* rows;
        },
      },
    } as unknown as Stripe);
  }
  it('names all missing event types once, ignoring disabled and foreign endpoints', async () => {
    await check(
      { ...endpoint, status: 'disabled' },
      { ...endpoint, url: 'https://other.example.org/api/stripe/webhooks' },
      { ...endpoint, enabled_events: ['customer.subscription.created'] }
    );
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert.mock.calls[0][0]).toContain(
      'charge.refunded, refund.failed'
    );
  });
  it('accepts wildcard or coverage across pages', async () => {
    await check(endpoint);
    await check(
      { ...endpoint, enabled_events: ['charge.refunded'] },
      {
        ...endpoint,
        enabled_events: ['customer.subscription.created', 'refund.failed'],
      }
    );
    expect(mocks.alert).not.toHaveBeenCalled();
  });
  it('distinguishes missing, unreadable and unconfigured endpoints', async () => {
    await check();
    await checkWebhookCoverage({} as Stripe);
    mocks.origin = '';
    await check();
    expect(mocks.alert.mock.calls.map(([message]) => message)).toEqual([
      expect.stringMatching(/No enabled/),
      expect.stringMatching(/permission/),
      expect.stringMatching(/URL unavailable/),
    ]);
  });
});

describe('active subscriptions', () => {
  const subscription = crypto.randomUUID();
  const active = new Set([subscription]);
  const invoice = { id: crypto.randomUUID(), amount_paid: 10, currency: 'usd' };
  function payment(amount: number, refunded = true) {
    const charge = {
      id: crypto.randomUUID(),
      paid: true,
      currency: 'usd',
      amount_captured: amount,
      amount_refunded: refunded ? amount : 0,
      refunded,
    };
    return {
      amount_paid: amount,
      payment: { payment_intent: { latest_charge: charge } },
    };
  }
  function reader(...payments: unknown[]) {
    return {
      invoices: { list: vi.fn().mockResolvedValue({ data: [invoice] }) },
      invoicePayments: {
        async *list() {
          yield* payments;
        },
      },
    } as unknown as Stripe;
  }
  it('checks a directly linked charge and alerts when evidence is missing', async () => {
    const { latest_charge: charge } = payment(10).payment.payment_intent;
    await checkActiveRefunds(
      reader({ amount_paid: 10, payment: { charge } }),
      active
    );
    await checkActiveRefunds(reader({ amount_paid: 10, payment: {} }), active);
    expect(mocks.alert.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('fully refunded'),
      expect.stringContaining('verify'),
    ]);
  });
  it('reports a fully reversed split payment only once across retries', async () => {
    const client = reader(payment(4), payment(6));
    mocks.receipt.mockResolvedValueOnce([{}]).mockResolvedValueOnce([]);
    await checkActiveRefunds(client, active);
    await checkActiveRefunds(client, active);
    expect(client.invoices.list).toHaveBeenCalledWith({
      subscription,
      status: 'paid',
      limit: 1,
    });
    expect(mocks.receipt.mock.calls[0][0].id).toEqual(
      mocks.receipt.mock.calls[1][0].id
    );
    expect(mocks.alert).toHaveBeenCalledTimes(1);
    expect(mocks.alert.mock.calls[0][0]).toContain('fully refunded');
  });
  it('skips partial refunds, zero and absent invoices', async () => {
    const client = reader(payment(4), payment(6, false));
    await checkActiveRefunds(client, active);
    vi.mocked(client.invoices.list)
      .mockResolvedValueOnce({ data: [] } as never)
      .mockResolvedValueOnce({ data: [{ amount_paid: 0 }] } as never);
    await checkActiveRefunds(client, active);
    await checkActiveRefunds(client, active);
    expect(mocks.alert).not.toHaveBeenCalled();
  });
  it('alerts on incomplete payments and receipt failures and continues after a read error', async () => {
    await checkActiveRefunds(reader(payment(3)), active);
    const client = reader(payment(10));
    vi.mocked(client.invoices.list).mockRejectedValueOnce(new Error());
    mocks.receipt.mockRejectedValueOnce(new Error());
    await checkActiveRefunds(
      client,
      new Set([subscription, crypto.randomUUID(), crypto.randomUUID()])
    );
    expect(mocks.alert.mock.calls.map(([message]) => message)).toEqual([
      expect.stringMatching(/verify/),
      expect.stringMatching(/fully refunded/),
      expect.stringMatching(/verify/),
    ]);
    expect(mocks.alert.mock.calls[2][2].failures).toBe(2);
  });
});
