import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import { invoiceRevenue } from '@/lib/billing/invoice-amounts';
import { env } from '@/lib/env-server';
import { refundFirstMonthAndCancel } from '@/lib/stripe/claim-rejection-refund';
import { stripe } from '@/lib/stripe/client';
import { assertStripeTestAccount } from '@/lib/stripe/test-price-contract';

vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
  captureError: vi.fn(),
}));

function requireSandbox(key: string | undefined, account: string | undefined) {
  if (!key?.startsWith('sk_test_') || !account)
    throw new Error('Stripe test credentials required');
  return account;
}

it('rejects missing credentials and non-test keys before any request', () => {
  expect(() => requireSandbox(undefined, 'test')).toThrow(
    'Stripe test credentials required'
  );
  expect(() =>
    requireSandbox(['sk', 'live', 'invalid'].join('_'), 'test')
  ).toThrow('Stripe test credentials required');
  expect(() => requireSandbox('sk_test_fixture', undefined)).toThrow(
    'Stripe test credentials required'
  );
  expect(requireSandbox('sk_test_fixture', 'test')).toBe('test');
});

const la = {
  country: 'US',
  state: 'CA',
  city: 'Los Angeles',
  postal_code: '90012',
  line1: '100 N Main St',
};
const jan = Date.UTC(2027, 0, 15) / 1000;
const cases = [
  ['Los Angeles', la],
  [
    'San Francisco',
    {
      ...la,
      city: 'San Francisco',
      postal_code: '94103',
      line1: '100 Market St',
    },
  ],
  [
    'New York',
    {
      ...la,
      state: 'NY',
      city: 'New York',
      postal_code: '10001',
      line1: '100 W 31st St',
    },
  ],
  [
    'Texas',
    {
      ...la,
      state: 'TX',
      city: 'Austin',
      postal_code: '78701',
      line1: '100 Congress Ave',
    },
  ],
  [
    'Canada',
    {
      ...la,
      country: 'CA',
      state: 'ON',
      city: 'Toronto',
      postal_code: 'M5H 2N2',
      line1: '100 Queen St W',
    },
  ],
] as const;
let step = 'credential check';

// Stripe Billing documents a refund's automatic liability reduction with a
// credit note referencing the existing refund. Never supply refund_amount.
// https://docs.stripe.com/tax/subscriptions#handle-refunds
async function verifyReversal(
  invoice: Stripe.Invoice,
  refund: Stripe.Refund,
  tax: number
) {
  assert(
    invoice.id && !invoice.livemode && refund.status === 'succeeded' && tax > 0
  );
  assert.equal(invoice.lines.data.length, 1);
  const line = invoice.lines.data[0];
  assert(line?.id && line.quantity === 1);
  step = 'credit original invoice line';
  const note = await stripe.creditNotes.create(
    {
      invoice: invoice.id,
      lines: [
        { type: 'invoice_line_item', invoice_line_item: line.id, quantity: 1 },
      ],
      refunds: [{ refund: refund.id, amount_refunded: refund.amount }],
    },
    { idempotencyKey: 'sandbox-note-' + refund.id }
  );
  step = 'credit status';
  assert.equal(note.status, 'issued');
  assert.equal(note.livemode, false);
  assert.equal(note.refunds.length, 1);
  step = 'credit refund link';
  const linked = note.refunds[0].refund;
  assert.equal(typeof linked === 'string' ? linked : linked.id, refund.id);
  assert.equal(note.refunds[0].amount_refunded, invoice.amount_paid);
  step = 'credit gross';
  assert.equal(note.total, invoice.amount_paid);
  step = 'credit net';
  assert.equal(note.total_excluding_tax, invoiceRevenue(invoice));
  step = 'credit taxes';
  assert.equal(
    note.total_taxes?.reduce((sum, t) => sum + t.amount, 0),
    tax
  );
}
function row(label: string, invoice: Stripe.Invoice) {
  assert.equal(invoice.livemode, false);
  assert.equal(invoice.status, 'paid');
  assert.equal(invoice.automatic_tax.status, 'complete');
  assert(invoice.customer_address?.country);
  const net = invoiceRevenue(invoice);
  const tax = invoice.amount_paid - net;
  console.info(`| ${label} | ${net} | ${tax} | ${invoice.amount_paid} |`);
  return tax;
}

async function exercise(
  label: string,
  address: Stripe.AddressParam | undefined,
  price: string,
  promo?: string,
  changeTo?: string
) {
  step = label;
  const renewal = label === 'Renewal';
  const clock = await stripe.testHelpers.testClocks.create({
    frozen_time: renewal ? Date.UTC(2026, 11, 15) / 1000 : jan,
  });
  try {
    const buyer = await stripe.customers.create({
      test_clock: clock.id,
      address,
      name: 'Synthetic Buyer',
    });
    const failedZip = label === 'Failed ZIP';
    const card = await stripe.paymentMethods.attach(
      failedZip ? 'pm_card_avsZipFail' : 'pm_card_visa',
      { customer: buyer.id }
    );
    const create = () =>
      stripe.subscriptions.create({
        customer: buyer.id,
        default_payment_method: card.id,
        items: [{ price }],
        automatic_tax: { enabled: true },
        payment_behavior: 'error_if_incomplete',
        ...(promo ? { discounts: [{ promotion_code: promo }] } : {}),
      });
    if (!address) {
      await assert.rejects(create, { code: 'customer_tax_location_invalid' });
      console.info('| Missing billing address | blocked | — | — |');
      return;
    }
    const sub = await create();
    assert(sub.automatic_tax.enabled && typeof sub.latest_invoice === 'string');
    const invoice = await stripe.invoices.retrieve(sub.latest_invoice);
    const tax = row(renewal ? 'December' : label, invoice);
    if (
      address.state === 'NY' ||
      address.state === 'TX' ||
      address.country === 'CA'
    )
      assert.equal(tax, 0);
    if (label.endsWith('included')) assert.equal(invoice.amount_paid, 2000);
    if (promo) assert.equal(invoiceRevenue(invoice), 1500);
    if (failedZip) {
      const payments = await stripe.invoicePayments.list({
        invoice: invoice.id,
        status: 'paid',
      });
      const pi = payments.data[0]?.payment.payment_intent;
      assert(typeof pi === 'string');
      const intent = await stripe.paymentIntents.retrieve(pi, {
        expand: ['latest_charge'],
      });
      const charge = intent.latest_charge;
      assert(charge && typeof charge !== 'string');
      assert.equal(
        charge.payment_method_details?.card?.checks?.address_postal_code_check,
        'fail'
      );
    }
    if (renewal) {
      await stripe.testHelpers.testClocks.advance(clock.id, {
        frozen_time: jan + 86400,
      });
      for (let i = 0; i < 90; i++) {
        await delay(2000);
        if (
          (await stripe.testHelpers.testClocks.retrieve(clock.id)).status ===
          'ready'
        )
          break;
      }
      const next = await stripe.subscriptions.retrieve(sub.id);
      assert(
        typeof next.latest_invoice === 'string' &&
          next.latest_invoice !== invoice.id
      );
      const renewed = await stripe.invoices.retrieve(next.latest_invoice);
      assert.equal(renewed.billing_reason, 'subscription_cycle');
      row(label, renewed);
    }
    if (changeTo) {
      const items = [{ id: sub.items.data[0].id, price: changeTo }];
      const preview = await stripe.invoices.createPreview({
        customer: buyer.id,
        subscription: sub.id,
        automatic_tax: { enabled: true },
        subscription_details: {
          items,
          proration_behavior: 'always_invoice',
          billing_cycle_anchor: { type: 'now' },
        },
      });
      const changed = await stripe.subscriptions.update(sub.id, {
        items,
        proration_behavior: 'always_invoice',
        billing_cycle_anchor: { type: 'now' },
        automatic_tax: { enabled: true },
      });
      assert(typeof changed.latest_invoice === 'string');
      const actual = await stripe.invoices.retrieve(changed.latest_invoice);
      assert.equal(actual.amount_paid, preview.amount_due);
      row('Plan change', actual);
    }
    if (label === 'Los Angeles added') {
      const refund = await refundFirstMonthAndCancel({
        subscriptionId: sub.id,
        idempotencyKey: randomUUID(),
      });
      assert(refund.refundId);
      const result = await stripe.refunds.retrieve(refund.refundId);
      assert.equal(result.status, 'succeeded');
      assert.equal(result.amount, invoice.amount_paid);
      step = 'refund credit note';
      await verifyReversal(invoice, result, tax);
      console.info(
        `| Full cash refund | ${-invoiceRevenue(invoice)} | ${-tax} | -${result.amount} |`
      );
    }
    return tax;
  } finally {
    await stripe.testHelpers.testClocks.del(clock.id);
  }
}

async function proof() {
  const account = requireSandbox(
    env.STRIPE_SECRET_KEY,
    process.env.STRIPE_TEST_ACCOUNT_ID
  );
  assertStripeTestAccount((await stripe.accounts.retrieve(null)).id, account);
  step = 'test tax setup';
  const settings = await stripe.tax.settings.retrieve();
  assert.equal(settings.livemode, false);
  if (!settings.head_office)
    await stripe.tax.settings.update({ head_office: { address: la } });
  const registrations = await stripe.tax.registrations.list({
    status: 'active',
    limit: 100,
  });
  assert(!registrations.has_more);
  const states = registrations.data
    .filter(r => r.country === 'US')
    .map(r => r.country_options.us?.state);
  assert(!states.includes('NY') && !states.includes('TX'));
  if (!states.includes('CA'))
    await stripe.tax.registrations.create({
      country: 'US',
      country_options: { us: { state: 'CA', type: 'state_sales_tax' } },
      active_from: 'now',
    });
  step = 'test fixtures';
  const product = await stripe.products.create({
    name: 'Synthetic SaaS tax proof',
    tax_code: 'txcd_10103001',
  });
  const price = async (
    unit_amount: number,
    tax_behavior: 'exclusive' | 'inclusive'
  ) =>
    (
      await stripe.prices.create({
        product: product.id,
        currency: 'usd',
        unit_amount,
        tax_behavior,
        recurring: { interval: 'month' },
      })
    ).id;
  const added = await price(2000, 'exclusive');
  const included = await price(2000, 'inclusive');
  const lock = await price(1200, 'exclusive');
  const coupon = await stripe.coupons.create({
    percent_off: 25,
    duration: 'once',
  });
  const promo = await stripe.promotionCodes.create({
    promotion: { type: 'coupon', coupon: coupon.id },
    max_redemptions: 1,
  });
  console.info(
    '| Synthetic case | Net cents | Tax cents | Paid cents |\n|---|---:|---:|---:|'
  );
  const california = [];
  for (const [city, address] of cases) {
    for (const [mode, id] of [
      ['added', added],
      ['included', included],
    ] as const) {
      const tax = await exercise(city + ' ' + mode, address, id);
      if (address.country === 'US' && address.state === 'CA')
        california.push(tax);
    }
  }
  await exercise('Missing', undefined, added);
  await exercise('Failed ZIP', la, added);
  await exercise('Promotion', la, added, promo.id);
  await exercise('Locked', la, lock, undefined, added);
  await exercise('Renewal', la, added);
  step = 'California collection';
  assert(california.every(t => t && t > 0));
}
if (process.env.RUN_STRIPE_TAX_PROOF === '1') {
  it('checks subscription tax in the pinned Stripe sandbox', async () => {
    expect(process.env.GITHUB_EVENT_NAME).toBe('workflow_dispatch');
    expect(process.env.GITHUB_REPOSITORY).toBe('JovieInc/Jovie');
    try {
      await proof();
    } catch (error) {
      const code =
        error instanceof Stripe.errors.StripeError ? error.code : undefined;
      const reason =
        code && /^[a-z_]+$/.test(code) ? ' ' + code.replaceAll('_', ' ') : '';
      throw new Error('Stripe sandbox proof failed at ' + step + reason);
    }
  }, 900000);
}
