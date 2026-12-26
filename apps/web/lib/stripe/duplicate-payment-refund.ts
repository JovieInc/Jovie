import 'server-only';
import type Stripe from 'stripe';
import { initialCharge } from './duplicate-payment';
import type { DuplicateSubscriptionResult } from './duplicate-subscription';

// Deliberately disconnected from webhooks, reconciliation and admin actions.
// Enabling live refunds needs founder approval and a separate code change.
export async function refundDuplicateInTestMode(
  client: Stripe,
  {
    keptSubscriptionId: first,
    canceledSubscriptionId: second,
  }: DuplicateSubscriptionResult
) {
  const kept = await client.subscriptions.retrieve(first);
  const canceled = await client.subscriptions.retrieve(second);
  const customer = canceled.customer;
  if (
    kept.livemode !== false ||
    canceled.livemode !== false ||
    typeof customer !== 'string' ||
    kept.customer !== customer ||
    first === second ||
    kept.status !== 'active' ||
    canceled.status !== 'canceled' ||
    kept.created > canceled.created ||
    (kept.created === canceled.created && first >= second)
  ) {
    throw new Error('Expected a canceled second test subscription');
  }
  const original = await initialCharge(first, customer, client);
  const duplicate = await initialCharge(second, customer, client);
  if (
    !duplicate ||
    !original ||
    duplicate.id === original.id ||
    duplicate.livemode !== false ||
    original.livemode !== false ||
    original.amount_refunded !== 0 ||
    original.disputed ||
    duplicate.disputed ||
    original.currency !== duplicate.currency ||
    original.amount !== duplicate.amount ||
    !original.captured ||
    !duplicate.captured ||
    original.created > duplicate.created
  ) {
    throw new Error('Expected two matching test payments');
  }
  if (duplicate.refunded) return;
  const refunds = await client.refunds.list({ charge: duplicate.id, limit: 1 });
  if (duplicate.amount_refunded !== 0 || refunds.data.length > 0) {
    throw new Error('Review the existing refund in Stripe');
  }
  return client.refunds.create(
    { charge: duplicate.id, amount: duplicate.amount, reason: 'duplicate' },
    {
      idempotencyKey: 'duplicate-subscription-refund:' + duplicate.id,
    }
  );
}
