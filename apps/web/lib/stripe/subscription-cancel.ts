/**
 * Ending Stripe subscriptions from server code: charge reversals, account
 * deletion, the duplicate-subscription guard and the user's own cancel.
 *
 * Every immediate cancel carries a Stripe idempotency key per purpose and
 * subscription, and an already-canceled subscription counts as canceled, so
 * a retried webhook, a retried deletion or a sweep can repeat the call
 * safely. None of these calls refunds or prorates: the defaults of
 * `subscriptions.cancel` create no credit and no invoice.
 *
 * The billing-lifecycle TLA-ts model (scripts/formal/models) mirrors who
 * calls these and when.
 */
import 'server-only';

import type Stripe from 'stripe';

import { cancelSubscription, stripe as defaultStripe } from './client';

/** Statuses in which Stripe still bills, or will bill once payment succeeds. */
export const BILLABLE_SUBSCRIPTION_STATUSES: ReadonlySet<Stripe.Subscription.Status> =
  new Set<Stripe.Subscription.Status>([
    'active',
    'trialing',
    'past_due',
    'unpaid',
    'incomplete',
  ]);

/** A customer holds a handful of subscriptions; one page covers them. */
const CUSTOMER_SUBSCRIPTION_PAGE = 100;

export type SubscriptionCancelPurpose =
  | 'charge-reversal'
  | 'account-deleted'
  | 'duplicate-subscription';

const ALREADY_CANCELED_ERROR_CODES = new Set([
  'resource_missing',
  'subscription_already_canceled',
]);

/** Stripe reports the subscription as already ended (or gone). */
export function isAlreadyCanceledStripeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code =
    'code' in error && typeof error.code === 'string' ? error.code : '';
  const message =
    'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
  return (
    ALREADY_CANCELED_ERROR_CODES.has(code) ||
    /already (?:been )?cancel+ed|no such subscription/i.test(message)
  );
}

export function subscriptionCancelIdempotencyKey(
  purpose: SubscriptionCancelPurpose,
  subscriptionId: string
): string {
  return `subscription-cancel:${purpose}:${subscriptionId}`;
}

/**
 * Cancel one subscription now. Resolves when it is canceled or already was;
 * throws on any other Stripe failure so the caller can retry.
 */
export async function cancelSubscriptionNow(
  subscriptionId: string,
  purpose: SubscriptionCancelPurpose,
  client: Pick<Stripe, 'subscriptions'> = defaultStripe
): Promise<void> {
  try {
    await client.subscriptions.cancel(
      subscriptionId,
      {},
      {
        idempotencyKey: subscriptionCancelIdempotencyKey(
          purpose,
          subscriptionId
        ),
      }
    );
  } catch (error) {
    if (isAlreadyCanceledStripeError(error)) return;
    throw error instanceof Error
      ? error
      : new Error(`Stripe cancel failed for ${subscriptionId}`);
  }
}

/** The customer's subscriptions that Stripe still bills. */
export async function listBillableSubscriptions(
  customerId: string,
  client: Pick<Stripe, 'subscriptions'> = defaultStripe
): Promise<Stripe.Subscription[]> {
  const page = await client.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: CUSTOMER_SUBSCRIPTION_PAGE,
  });
  return page.data.filter(subscription =>
    BILLABLE_SUBSCRIPTION_STATUSES.has(subscription.status)
  );
}

/**
 * Cancel every subscription of the customer that Stripe still bills.
 * Returns the ids it canceled; throws when listing or any cancel fails, so
 * the caller keeps the customer id and the stale-customer sweep retries.
 */
export async function cancelCustomerSubscriptionsNow(
  customerId: string,
  purpose: SubscriptionCancelPurpose,
  client: Pick<Stripe, 'subscriptions'> = defaultStripe
): Promise<string[]> {
  const billable = await listBillableSubscriptions(customerId, client);
  for (const subscription of billable) {
    await cancelSubscriptionNow(subscription.id, purpose, client);
  }
  return billable.map(subscription => subscription.id);
}

/** A renewal date alone is not a scheduled cancellation. */
export function confirmedCancellationDate(
  subscription: Stripe.Subscription
): string {
  // Stripe moved period timestamps to subscription items in 2025-03-31.
  const seconds =
    subscription.cancel_at ??
    Reflect.get(subscription, 'current_period_end') ??
    subscription.items?.data?.[0]?.current_period_end;
  if (
    subscription.cancel_at_period_end !== true ||
    typeof seconds !== 'number' ||
    !Number.isSafeInteger(seconds) ||
    seconds <= 0
  ) {
    throw new Error('Stripe did not confirm the cancellation date');
  }
  return new Date(seconds * 1000).toISOString();
}

/**
 * The user's cancel: schedule every other subscription of the customer that
 * still renews to end at its period end, like the stored one. A customer can
 * hold two when a second checkout raced the session guard; cancelling only
 * the stored id would leave the other one billing.
 */
export async function scheduleOtherSubscriptionsCancel(
  customerId: string,
  cancelledSubscriptionId: string,
  client: Pick<Stripe, 'subscriptions'> = defaultStripe
): Promise<string[]> {
  const billable = await listBillableSubscriptions(customerId, client);
  const others = billable.filter(
    subscription =>
      subscription.id !== cancelledSubscriptionId &&
      subscription.cancel_at_period_end !== true
  );
  for (const subscription of others) {
    confirmedCancellationDate(await cancelSubscription(subscription.id));
  }
  return others.map(subscription => subscription.id);
}
