import type Stripe from 'stripe';
import { expect, it } from 'vitest';
import { invoiceRevenue } from './invoice-amounts';

const invoice = (facts: Partial<Stripe.Invoice>) =>
  invoiceRevenue({
    amount_paid: 1100,
    total: 1100,
    total_excluding_tax: 1000,
    total_taxes: null,
    ...facts,
  });

it('counts what a sale earned, never the tax added on top', () => {
  expect(invoice({})).toBe(1000);
  expect(
    invoice({
      total_excluding_tax: null,
      total_taxes: [{ amount: 100 }] as Stripe.Invoice['total_taxes'],
    })
  ).toBe(1000);
});
it('splits a part payment and leaves an untaxed or free invoice alone', () => {
  expect(invoice({ amount_paid: 550 })).toBe(500);
  expect(invoice({ total_excluding_tax: 1100 })).toBe(1100);
  expect(invoice({ amount_paid: 0, total: 0, total_excluding_tax: 0 })).toBe(0);
});
