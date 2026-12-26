import type Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import { refundDuplicatePayment } from '@/lib/stripe/duplicate-payment-refund';

vi.mock('@/lib/stripe/client', () => ({ stripe: {} }));
vi.mock('@/lib/stripe/duplicate-payment-store', () => ({}));
vi.mock('@/lib/notifications/providers/slack', () => ({}));

const review = { keptSubscriptionId: 'sub_a', canceledSubscriptionId: 'sub_b' };

function fixture(overrides: Record<string, unknown> = {}) {
  const create = vi.fn().mockResolvedValue({ id: 're_test' });
  const client = {
    subscriptions: {
      retrieve: async (id: string) => ({
        id,
        livemode: false,
        customer: 'cus_test',
        items: { data: [{ price: { id: 'price_test' } }] },
        created: id === 'sub_a' ? 1 : 2,
        status: id === 'sub_a' ? 'active' : 'canceled',
      }),
    },
    invoices: {
      list: async ({ subscription }: { subscription: string }) => ({
        data: [
          {
            id: 'in_' + subscription,
            status: 'paid',
            customer: 'cus_test',
            billing_reason: 'subscription_create',
            amount_paid: 1000,
          },
        ],
      }),
    },
    invoicePayments: {
      list: async ({ invoice }: { invoice: string }) => ({
        data: [
          { amount_paid: 1000, payment: { payment_intent: 'pi_' + invoice } },
        ],
      }),
    },
    paymentIntents: {
      retrieve: async (id: string) => ({ latest_charge: 'ch_' + id }),
    },
    charges: {
      retrieve: async (id: string) => ({
        id,
        livemode: false,
        created: id.endsWith('_a') ? 1 : 2,
        customer: 'cus_test',
        captured: true,
        paid: true,
        currency: 'usd',
        amount: 1000,
        amount_refunded: 0,
        ...(id.endsWith('_b') ? overrides : {}),
      }),
    },
    refunds: { list: vi.fn().mockResolvedValue({ data: [] }), create },
  };
  return {
    create,
    client,
    run: () =>
      refundDuplicatePayment(client as unknown as Stripe, review, true),
  };
}

it('uses only the newer test charge and a stable refund key', async () => {
  const { run, create } = fixture();
  await run();
  await run();
  for (const call of create.mock.calls)
    expect(call).toEqual([
      { charge: 'ch_pi_in_sub_b', amount: 1000, reason: 'duplicate' },
      { idempotencyKey: 'duplicate-subscription-refund:ch_pi_in_sub_b' },
    ]);
  expect(create).toHaveBeenCalledTimes(2);
});
it.each([
  { livemode: true },
  { customer: 'cus_other' },
  { amount_refunded: 1 },
  { currency: 'eur' },
  { disputed: true },
  { created: 0 },
])('blocks an unsafe payment %o', async overrides => {
  const { run, create } = fixture(overrides);
  await expect(run()).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
});
it('does not repeat a settled or in-flight refund', async () => {
  const settled = fixture({ refunded: true });
  await settled.run();
  expect(settled.create).not.toHaveBeenCalled();
  const pending = fixture();
  pending.client.refunds.list.mockResolvedValue({
    data: [{ status: 'pending' }],
  });
  await expect(pending.run()).rejects.toThrow();
  expect(pending.create).not.toHaveBeenCalled();
});
it('defaults to no automatic refund and refuses a live subscription in a test run', async () => {
  const { client, create, run } = fixture();
  await refundDuplicatePayment(client as unknown as Stripe, review);
  expect(create).not.toHaveBeenCalled();
  const retrieve = client.subscriptions.retrieve;
  client.subscriptions.retrieve = async (id: string) => ({
    ...(await retrieve(id)),
    livemode: true,
  });
  await expect(run()).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
});
