import 'server-only';
import type Stripe from 'stripe';
import { initialCharge } from './duplicate-payment';
import type { DuplicateSubscriptionResult } from './duplicate-subscription';

// Changing this setting requires founder approval and a reviewed deploy.
// A test run can opt in only for verified sandbox objects.
export const AUTOMATIC_DUPLICATE_REFUNDS: boolean = false;

export async function refundDuplicatePayment(
  client: Stripe,
  {
    keptSubscriptionId: first,
    canceledSubscriptionId: second,
  }: DuplicateSubscriptionResult,
  testRun = false
) {
  if (!testRun && !AUTOMATIC_DUPLICATE_REFUNDS) return;
  const live = !testRun;

  const kept = await client.subscriptions.retrieve(first);
  const canceled = await client.subscriptions.retrieve(second);
  const customer = canceled.customer;
  if (
    kept.livemode !== live ||
    canceled.livemode !== live ||
    typeof customer !== 'string' ||
    kept.customer !== customer ||
    first === second ||
    kept.status !== 'active' ||
    kept.items.data.length !== 1 ||
    canceled.items.data.length !== 1 ||
    !kept.items.data[0]?.price.id ||
    kept.items.data[0].price.id !== canceled.items.data[0]?.price.id ||
    canceled.status !== 'canceled' ||
    kept.created > canceled.created ||
    (kept.created === canceled.created && first >= second)
  ) {
    throw new Error('Expected a canceled second subscription');
  }
  const original = await initialCharge(first, customer, client);
  const duplicate = await initialCharge(second, customer, client);
  if (
    !duplicate ||
    !original ||
    duplicate.id === original.id ||
    duplicate.livemode !== live ||
    original.livemode !== live ||
    original.amount_refunded !== 0 ||
    original.disputed ||
    duplicate.disputed ||
    original.currency !== duplicate.currency ||
    original.amount !== duplicate.amount ||
    !original.captured ||
    !duplicate.captured ||
    original.created > duplicate.created
  ) {
    throw new Error('Expected two matching payments');
  }
  if (duplicate.refunded) return;
  const refunds = await client.refunds.list({ charge: duplicate.id, limit: 1 });
  if (duplicate.amount_refunded !== 0 || refunds.data.length > 0) {
    throw new Error('Stripe already has a request to return this payment');
  }
  return client.refunds.create(
    { charge: duplicate.id, amount: duplicate.amount, reason: 'duplicate' },
    {
      idempotencyKey: 'duplicate-subscription-refund:' + duplicate.id,
    }
  );
}
