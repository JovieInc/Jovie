import { expect, it, vi } from 'vitest';

vi.mock('@/lib/stripe/client', () => ({
  stripe: {
    invoices: { list: api.list, createPreview: api.preview },
    invoicePayments: { list: api.payments },
    products: { retrieve: api.product },
  },
}));

import { paidWith, receiptCharges } from './receipt-charges';
import { receiptFacts } from './receipt-facts';

it.each([
  [{ type: 'apple_pay' }, 'Apple Pay, Visa ending 4242'],
  [null, 'Visa ending 4242'],
] as const)('formats charge card wallet %j', (wallet, expected) => {
  expect(paidWith({ card: { brand: 'visa', last4: '4242', wallet } })).toBe(
    expected
  );
});
it('leaves out the payment method without a card or wallet', () =>
  expect(paidWith({})).toBeNull());

const api = vi.hoisted(() => ({
  list: vi.fn(),
  preview: vi.fn(),
  payments: vi.fn(),
  product: vi.fn(),
}));

import type Stripe from 'stripe';
import { getSubscriptionReceipt } from './templates/subscription-receipt';

const customer = {
  id: 'demo',
  email: 'nora@artist.example',
  name: 'Nora Vale',
  pending: true,
};
const invoice = {
  id: 'in_demo',
  amount_paid: 2000,
  currency: 'usd',
  status_transitions: { paid_at: 100 },
  lines: { data: [] },
  total_taxes: [{ amount: 120 }, { amount: 80 }],
} as unknown as Stripe.Invoice;
const subscription = {
  id: 'sub_demo',
  items: {
    data: [
      {
        price: {
          product: 'prod_demo',
          recurring: { interval: 'month', interval_count: 1 },
        },
        current_period_end: 200,
      },
    ],
  },
} as unknown as Stripe.Subscription;

it('uses the settled charge and preview even after a free trial and out-of-order delivery', async () => {
  api.list.mockReturnValue([
    { ...invoice, id: 'free', amount_paid: 0 },
    { ...invoice, id: 'later', status_transitions: { paid_at: 120 } },
    invoice,
  ]);
  api.payments.mockResolvedValue({
    data: [
      {
        payment: {
          payment_intent: {
            latest_charge: {
              payment_method_details: {
                card: {
                  wallet: { type: 'apple_pay' },
                  brand: 'visa',
                  last4: '4242',
                },
              },
            },
          },
        },
      },
    ],
  });
  api.preview.mockResolvedValue({
    amount_due: 2000,
    currency: 'usd',
    next_payment_attempt: 205,
  });
  api.product.mockResolvedValue({ name: 'Jovie Pro' });
  const charges = await receiptCharges(invoice.id);
  const result = await receiptFacts(
    invoice,
    subscription,
    customer,
    charges.card
  );
  expect(result).toMatchObject({
    first: true,
    pending: true,
    firstName: 'Nora',
    card: 'Apple Pay, Visa ending 4242',
    tax: 200,
    nextAt: 205,
    nextAmount: 2000,
  });
  expect(api.payments).toHaveBeenCalledWith(
    expect.objectContaining({ invoice: invoice.id, status: 'paid' })
  );

  for (const first of [true, false]) {
    const { text } = getSubscriptionReceipt({ ...result, first });
    expect(text).toContain(
      'Renews every month at $20 until you cancel. Cancel any time in Billing'
    );
    expect(text).toContain('Plan: Jovie Pro, monthly');
    expect(text).toContain('Paid with: Apple Pay, Visa ending 4242');
  }
});
it('recognizes a renewal, skips preview on cancellation, and omits unavailable facts', async () => {
  api.preview.mockClear();
  api.list.mockReturnValue([
    { ...invoice, id: 'earlier', status_transitions: { paid_at: 50 } },
  ]);
  api.payments.mockResolvedValue({ data: [] });
  api.product.mockResolvedValue({ deleted: true });
  const result = await receiptFacts(
    invoice,
    { ...subscription, cancel_at_period_end: true },
    { ...customer, name: 'DJ Demo' },
    null
  );
  expect(result).toMatchObject({
    first: false,
    firstName: null,
    card: null,
    endsAt: 200,
    product: null,
  });
  expect(api.preview).not.toHaveBeenCalled();
  expect(getSubscriptionReceipt(result).text).not.toMatch(
    /Next payment|Renews every|View invoice|Paid with/
  );
});
