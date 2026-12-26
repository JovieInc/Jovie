import 'server-only';
import type Stripe from 'stripe';
import { captureCriticalError } from '@/lib/error-tracking';
import { sendSlackMessage } from '@/lib/notifications/providers/slack';
import { stripe } from './client';
import { pendingReviews, resolveReview } from './duplicate-payment-store';
import type { DuplicateSubscriptionResult } from './duplicate-subscription';

function id(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id;
}

// Never use the customer's latest charge. It could belong to the kept plan.
export async function initialCharge(
  subscription: string,
  customer: string,
  client: Stripe = stripe
) {
  const invoices = await client.invoices.list({
    subscription,
    customer,
    limit: 10,
  });
  const invoice = invoices.data.find(
    item => item.billing_reason === 'subscription_create'
  );
  if (
    !invoice ||
    id(invoice.customer) !== customer ||
    invoice.status !== 'paid'
  )
    throw new Error('Initial invoice unconfirmed');
  if (invoice.amount_paid === 0) return null;
  const payments = await client.invoicePayments.list({
    invoice: invoice.id,
    status: 'paid',
    limit: 2,
  });
  const [entry] = payments.data;
  if (
    !entry ||
    payments.data.length !== 1 ||
    entry.amount_paid !== invoice.amount_paid
  )
    throw new Error('No single matching invoice payment');
  const intent = id(entry.payment.payment_intent);
  const chargeId = intent
    ? id((await client.paymentIntents.retrieve(intent)).latest_charge)
    : id(entry.payment.charge);
  if (!chargeId) throw new Error('No charge found');
  const charge = await client.charges.retrieve(chargeId);
  if (
    !charge.paid ||
    id(charge.customer) !== customer ||
    charge.amount !== invoice.amount_paid
  )
    throw new Error('Charge does not match invoice');
  return charge;
}

export async function reviewPayment(review: DuplicateSubscriptionResult) {
  const { canceledSubscriptionId: second, keptSubscriptionId: first } = review;
  try {
    const sub = await stripe.subscriptions.retrieve(second);
    const customer = id(sub.customer);
    if (sub.status !== 'canceled' || !customer || first === second)
      throw new Error('Duplicate cancellation unconfirmed');
    const charge = await initialCharge(second, customer);
    if (!charge || charge.refunded) {
      await resolveReview(second);
      return;
    }
    const result = await sendSlackMessage({
      text: [
        'Review a possible double charge.',
        'Stripe payment ' +
          charge.id +
          ' on canceled subscription ' +
          second +
          '. Kept ' +
          first +
          '.',
        'Check both payments and any refunds in Stripe before returning the outstanding amount.',
      ].join('\n'),
    });
    if (result.status !== 'sent')
      throw new Error('Duplicate charge reminder not delivered');
  } catch (error) {
    await captureCriticalError(
      'Duplicate payment review needs attention',
      error,
      { ...review }
    );
  }
}

// Read-only in Stripe. Keep unresolved payments on the daily pass.
export async function remindDuplicatePayments() {
  const pending = await pendingReviews();
  for (const review of pending) await reviewPayment(review);
}
