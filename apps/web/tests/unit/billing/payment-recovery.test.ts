// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type Stripe from 'stripe';
import { expect, it, vi } from 'vitest';
import {
  assertArtistVisibilityStripeTestPrice,
  assertStripeTestAccount,
  getRequiredStripeTestConfig,
} from '@/lib/stripe/test-price-contract';

const state = vi.hoisted(() => ({
  customer: '',
  subscription: '',
  alert: vi.fn(async (_message: { text: string }) => ({ status: 'sent' })),
}));
// The customer and subscriptions exist only in Stripe's sandbox. No app DB,
// session cookies, external Slack recipients or production credentials.
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'payment-proof' }),
}));
vi.mock('@/lib/stripe/customer-sync', () => ({
  getUserBillingInfo: async () => ({
    success: true,
    data: {
      isPro: true,
      stripeCustomerId: state.customer,
      stripeSubscriptionId: state.subscription,
    },
  }),
}));
vi.mock('@/lib/stripe/duplicate-payment-store', () => ({
  queueReview: vi.fn(),
  resolveReview: vi.fn(),
  pendingReviews: async () => [],
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: state.alert,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
  captureError: vi.fn(),
}));

const manual = process.env.GITHUB_WORKFLOW === 'Payment recovery proof';
function report(step: string) {
  if (manual && process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, step + '\n\n');
}

it('rejects a live secret before Stripe receives a request', () => {
  expect(() =>
    getRequiredStripeTestConfig({
      STRIPE_SECRET_KEY: ['sk', 'live', 'invalid'].join('_'),
      STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: 'price_fixture',
      STRIPE_TEST_ACCOUNT_ID: 'acct_fixture',
      STRIPE_WEBHOOK_SECRET: 'fixture',
    })
  ).toThrow(/sk_test/);
});

async function tick(stripe: Stripe, clock: string, time: number) {
  await stripe.testHelpers.testClocks.advance(clock, { frozen_time: time });
  for (let i = 0; i < 90; i++) {
    await delay(2000);
    const current = await stripe.testHelpers.testClocks.retrieve(clock);
    if (current.status === 'ready' && current.frozen_time === time) return;
    if (current.status === 'internal_failure') break;
  }
  throw new Error('Test clock did not reach target');
}

async function proof() {
  report('Checking Stripe test credentials, account and configured offer.');
  const config = getRequiredStripeTestConfig({
    STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY:
      process.env.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY,
    STRIPE_TEST_ACCOUNT_ID: process.env.STRIPE_TEST_ACCOUNT_ID,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
  });
  const { stripe } = await import('@/lib/stripe/client');
  const { env } = await import('@/lib/env-server');
  if (env.STRIPE_SECRET_KEY !== config.secretKey)
    throw new Error('Client key mismatch');
  assertStripeTestAccount(
    (await stripe.accounts.retrieve(null)).id,
    config.accountId
  );
  const price = await stripe.prices.retrieve(config.priceId);
  assertArtistVisibilityStripeTestPrice(price);
  if (price.livemode !== false || !price.unit_amount)
    throw new Error('Unsafe test price');
  const { screens } = await import('./payment-proof-screens');
  const { POST } = await import('@/app/api/stripe/cancel/route');
  const { refundFirstMonthAndCancel, readClaimRefundStatus } = await import(
    '@/lib/stripe/claim-rejection-refund'
  );
  const { initialCharge } = await import('@/lib/stripe/duplicate-payment');
  const { cancelIfDuplicateSubscription } = await import(
    '@/lib/stripe/duplicate-subscription'
  );
  const { resolvePlanFromPriceIds, subscriptionPriceIds } = await import(
    '@/lib/stripe/subscription-plan'
  );

  report('Test account and offer verified. Creating disposable test customer.');
  const clock = await stripe.testHelpers.testClocks.create({
    frozen_time: Math.floor(Date.now() / 1000),
    name: 'Jovie payment recovery',
  });
  if (clock.livemode !== false) throw new Error('Unsafe clock');
  try {
    const email = 'payment-' + randomUUID() + '@example.test';
    const customer = await stripe.customers.create({
      test_clock: clock.id,
      email,
    });
    if (
      customer.livemode !== false ||
      customer.email !== email ||
      customer.test_clock !== clock.id
    )
      throw new Error('Unsafe customer');
    state.customer = customer.id;
    const card = await stripe.paymentMethods.attach('pm_card_visa', {
      customer: customer.id,
    });
    const pay = async () => {
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: price.id }],
        default_payment_method: card.id,
        payment_behavior: 'error_if_incomplete',
      });
      const charge = await initialCharge(subscription.id, customer.id);
      if (
        subscription.livemode !== false ||
        subscription.customer !== customer.id ||
        !charge ||
        charge.livemode !== false ||
        charge.amount !== price.unit_amount ||
        charge.currency !== price.currency ||
        !charge.captured ||
        charge.refunded ||
        subscription.status !== 'active'
      )
        throw new Error('Payment unconfirmed');
      return { subscription, charge };
    };
    const original = await pay();
    const plan = resolvePlanFromPriceIds(
      subscriptionPriceIds(original.subscription)
    );
    if (plan?.plan !== 'pro') throw new Error('Missing paid plan');
    report(
      'First payment captured for the configured monthly price and currency.'
    );
    state.subscription = original.subscription.id;
    const response = await POST();
    const receipt = await response.json();
    const scheduled = await stripe.subscriptions.retrieve(state.subscription);
    const end =
      scheduled.cancel_at ?? scheduled.items.data[0]?.current_period_end;
    if (
      !response.ok ||
      !receipt.success ||
      !receipt.cancelAtPeriodEnd ||
      !scheduled.cancel_at_period_end ||
      !end ||
      Date.parse(receipt.cancelAt) !== end * 1000
    )
      throw new Error('Unconfirmed cancellation date');
    const screen = {
      success: receipt.success,
      cancelAtPeriodEnd: receipt.cancelAtPeriodEnd,
      paid: scheduled.status === 'active',
      amount: price.unit_amount,
      currency: price.currency,
      plan: plan.plan,
      cancelAt: receipt.cancelAt,
      refundConfirmed: false,
    };
    report(
      'Stripe confirmed the scheduled cancellation. Checking the date in Billing.'
    );
    await screens('cancel', screen);
    await tick(stripe, clock.id, end + 60);
    const ended = await stripe.subscriptions.retrieve(state.subscription);
    if (ended.status !== 'canceled' || ended.ended_at !== end)
      throw new Error('Plan did not end on the displayed date');
    report(
      'Cancellation date matched the end of access on the Stripe test clock.'
    );
    const refund = await refundFirstMonthAndCancel({
      subscriptionId: state.subscription,
      idempotencyKey: 'recovery-' + state.subscription,
    });
    if (
      !refund.refundId ||
      !refund.canceled ||
      refund.amount !== original.charge.amount
    )
      throw new Error('No return recorded');
    const settled = await stripe.refunds.retrieve(refund.refundId);
    const returned = await stripe.charges.retrieve(original.charge.id);
    if (
      settled.status !== 'succeeded' ||
      returned.livemode !== false ||
      settled.charge !== returned.id ||
      settled.currency !== price.currency ||
      settled.amount !== returned.amount ||
      !returned.refunded ||
      returned.amount_refunded !== returned.amount
    )
      throw new Error('Money mismatch');
    const after = await stripe.subscriptions.retrieve(state.subscription);
    if (after.status !== 'canceled') throw new Error('Paid access persisted');
    report(
      'Stripe confirmed a full refund. Checking the claim decision screen.'
    );
    await screens('refund', {
      ...screen,
      paid: false,
      refundConfirmed:
        (await readClaimRefundStatus(refund.refundId)) === 'succeeded',
    });
    report(
      'Full payment returned on the original charge. Subscription canceled. Screens show the app components with test data.'
    );
    const invoiceId = original.subscription.latest_invoice;
    if (typeof invoiceId !== 'string') throw new Error('Missing invoice');
    const invoice = await stripe.invoices.retrieve(invoiceId);
    const addressed =
      invoice.customer_email === email &&
      (!returned.receipt_email || returned.receipt_email === email);
    report(
      addressed
        ? 'Invoice addressed to the test customer. Refund email content and delivery unproven.'
        : 'Receipt recipient mismatch.'
    );

    // A plan that has already ended cannot be double billed. Start a new
    // paid period on this same customer before racing the second checkout.
    const kept = await pay();
    await tick(stripe, clock.id, end + 120);
    const second = await pay();
    report(
      'Two overlapping test payments captured. Checking duplicate handling.'
    );
    const result = await cancelIfDuplicateSubscription(
      second.subscription,
      customer.id,
      stripe,
      true
    );
    const originalAfter = await stripe.charges.retrieve(kept.charge.id);
    const secondAfter = await stripe.charges.retrieve(second.charge.id);
    if (
      result?.keptSubscriptionId !== kept.subscription.id ||
      result.canceledSubscriptionId !== second.subscription.id ||
      originalAfter.amount_refunded !== 0 ||
      !secondAfter.refunded ||
      secondAfter.amount_refunded !== secondAfter.amount ||
      (await stripe.subscriptions.retrieve(kept.subscription.id)).status !==
        'active' ||
      (await stripe.subscriptions.retrieve(second.subscription.id)).status !==
        'canceled'
    )
      throw new Error('Duplicate recovery failed');
    expect(state.alert).toHaveBeenCalledExactlyOnceWith({
      text: expect.stringContaining(second.charge.id),
    });
    report(
      'Only the second charge was returned. The first plan remains active. Captured the Slack message locally and checked its charge ID.'
    );
    if (!addressed) throw new Error('Wrong recipient');
  } finally {
    const deleted = await stripe.testHelpers.testClocks.del(clock.id);
    if (!deleted.deleted) throw new Error('Test clock cleanup unconfirmed');
    report('Removed the throwaway test clock and customer.');
  }
}

if (manual) {
  it('proves the test payment lifecycle', async () => {
    if (
      process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      process.env.GITHUB_REF !== 'refs/heads/main' ||
      process.env.GITHUB_REPOSITORY !== 'JovieInc/Jovie'
    )
      throw new Error('Manual main only');
    await proof();
    report('Payment recovery checks complete.');
  }, 900000);
}
