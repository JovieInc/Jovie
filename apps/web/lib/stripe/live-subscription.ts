/**
 * The customer-level entitlement read: which live Stripe subscription, if any,
 * still grants this customer a paid plan.
 *
 * Billing writes are keyed by one subscription id, but a customer can hold two
 * live subscriptions (a second checkout session completed before the guard in
 * checkExistingPlanSubscription saw the first). Ending one of them must not
 * downgrade a customer the other one still pays for. A TLA-ts model of
 * webhook ordering found that lockout (JOV-17550); the downgrade writer and
 * daily reconciliation both call this read before they revoke access.
 */
import type Stripe from 'stripe';

import { stripe as defaultStripe } from './client';
import type { PlanType } from './config';
import {
  resolvePlanFromPriceIds,
  subscriptionPriceIds,
} from './subscription-plan';

/** Subscription statuses that grant paid access (mirrors webhooks/utils). */
const LIVE_STATUSES = new Set<Stripe.Subscription.Status>([
  'active',
  'trialing',
]);

/** A customer can hold a handful of subscriptions; one page covers them. */
const CUSTOMER_SUBSCRIPTION_PAGE = 100;

export interface LiveSubscriptionGrant {
  readonly subscription: Stripe.Subscription;
  readonly priceId: string;
  readonly plan: Exclude<PlanType, 'free'>;
}

/**
 * Pick the subscription that grants access from a customer's subscriptions:
 * live status, a price that maps to a paid plan, and not the excluded one.
 * The newest one wins, so a customer who moved plans keeps the latest plan.
 */
export function pickLiveGrantingSubscription(
  subscriptions: readonly Stripe.Subscription[],
  excludeSubscriptionId?: string | null
): LiveSubscriptionGrant | null {
  let best: LiveSubscriptionGrant | null = null;
  for (const subscription of subscriptions) {
    if (subscription.id === excludeSubscriptionId) continue;
    if (!LIVE_STATUSES.has(subscription.status)) continue;
    const resolved = resolvePlanFromPriceIds(
      subscriptionPriceIds(subscription)
    );
    if (!resolved) continue;
    if (!best || subscription.created > best.subscription.created) {
      best = { subscription, ...resolved };
    }
  }
  return best;
}

/**
 * Read a customer's subscriptions from Stripe and return the live one that
 * grants a paid plan, excluding `excludeSubscriptionId` (the subscription that
 * just ended). Throws on a Stripe failure: callers revoke access only on a
 * completed read, and a thrown webhook is retried rather than lost.
 */
export async function findLiveGrantingSubscription(
  customerId: string,
  options: {
    readonly excludeSubscriptionId?: string | null;
    readonly stripe?: Pick<Stripe, 'subscriptions'>;
  } = {}
): Promise<LiveSubscriptionGrant | null> {
  const client = options.stripe ?? defaultStripe;
  const page = await client.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: CUSTOMER_SUBSCRIPTION_PAGE,
  });
  return pickLiveGrantingSubscription(page.data, options.excludeSubscriptionId);
}
