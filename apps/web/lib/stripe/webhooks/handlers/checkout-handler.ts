/**
 * Checkout Session Handler
 *
 * Handles Stripe checkout.session.completed webhook events.
 * This event fires when a customer completes a checkout session
 * (i.e., successfully pays for a subscription).
 *
 * Processing flow:
 * 1. Extract user ID from session metadata (clerk_user_id)
 * 2. If metadata missing, fallback to customer ID lookup
 * 3. Retrieve the subscription from Stripe API
 * 4. Cancel it when it is the customer's second live plan subscription
 *    (lib/stripe/duplicate-subscription.ts)
 * 5. Otherwise process subscription to update user billing status
 * 6. Invalidate billing cache
 */

import type Stripe from 'stripe';

import { captureCriticalError, logFallback } from '@/lib/error-tracking';
import { extractCheckoutCorrelation } from '@/lib/stripe/checkout-correlation';
import { stripe } from '@/lib/stripe/client';
import { cancelIfDuplicateSubscription } from '@/lib/stripe/duplicate-subscription';

import { BaseSubscriptionHandler } from '../base-handler';
import {
  canCompleteIdempotentPostEffects,
  recordClaimPayment,
  runActiveSubscriptionPostEffects,
} from '../post-activation';
import type {
  HandlerResult,
  SupportedEventType,
  WebhookContext,
} from '../types';
import {
  getCustomerId,
  getUserIdFromStripeCustomer,
  invalidateBillingCache,
} from '../utils';

/**
 * Handler for checkout.session.completed events.
 *
 * When a customer completes checkout, this handler:
 * - Identifies the user via metadata or customer ID fallback
 * - Retrieves the subscription details from Stripe
 * - Updates the user's billing status to pro
 * - Invalidates billing cache for immediate UI updates
 *
 * @example
 * ```ts
 * const handler = new CheckoutSessionHandler();
 * const result = await handler.handle({
 *   event: stripeEvent,
 *   stripeEventId: 'evt_123',
 *   stripeEventTimestamp: new Date()
 * });
 * ```
 */
export class CheckoutSessionHandler extends BaseSubscriptionHandler {
  /**
   * Event types handled by this handler.
   */
  readonly eventTypes: readonly SupportedEventType[] = [
    'checkout.session.completed',
  ] as const;

  /**
   * Process a checkout.session.completed webhook event.
   *
   * @param context - Webhook context containing the event and metadata
   * @returns Handler result indicating success, skip, or error
   * @throws If user cannot be identified or subscription processing fails
   */
  async handle(context: WebhookContext): Promise<HandlerResult> {
    const { event, stripeEventId, stripeEventTimestamp } = context;
    const session = event.data.object as Stripe.Checkout.Session;

    // Extract user ID from session metadata
    let userId = session.metadata?.clerk_user_id;
    const customerId = getCustomerId(session.customer);

    // Fallback: Look up user by Stripe customer ID if metadata is missing
    if (!userId && customerId) {
      await logFallback('No user ID in checkout session metadata', {
        event: 'checkout.session.completed',
      });
      userId = (await getUserIdFromStripeCustomer(customerId)) ?? undefined;
    }

    if (!userId) {
      await captureCriticalError(
        'Cannot identify user for checkout session',
        new Error('Missing user ID in checkout session'),
        {
          route: '/api/stripe/webhooks',
          event: 'checkout.session.completed',
        }
      );
      throw new Error('Missing user ID in checkout session');
    }

    // Get subscription details to determine the plan
    // Checkout sessions for subscriptions always have a subscription ID
    if (!session.subscription) {
      // This might be a one-time payment checkout, skip processing
      return {
        success: true,
        skipped: true,
        reason: 'checkout_session_has_no_subscription',
      };
    }

    const subscriptionId =
      typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription.id;

    // Retrieve full subscription from Stripe API
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);

    // A second checkout that raced the session guard is cancelled and
    // flagged for refund instead of activating a second billing subscription.
    const duplicate = await cancelIfDuplicateSubscription(
      subscription,
      getCustomerId(subscription.customer) ?? customerId
    );
    if (duplicate) {
      return {
        success: true,
        skipped: true,
        reason: 'duplicate_subscription_canceled',
      };
    }

    // Process subscription and update user billing status
    const result = await this.processSubscription({
      subscription,
      userId,
      stripeEventId,
      stripeEventTimestamp,
      eventType: 'subscription_created',
      correlation: extractCheckoutCorrelation(session.metadata),
    });

    // Invalidate the same canonical identity used by billing-status reads
    // before the required outcome receipt so a retry still sees fresh Pro.
    await invalidateBillingCache(result.appUserId ?? userId);

    if (canCompleteIdempotentPostEffects(result) && result.isActive) {
      if (!result.appUserId) {
        throw new Error('Billing update omitted canonical app user ID');
      }

      const { acquisitionId } = extractCheckoutCorrelation(session.metadata);
      await runActiveSubscriptionPostEffects({
        appUserId: result.appUserId,
        userId,
        subscription,
        plan: result.plan,
        correlation: result.correlation,
        acquisitionId,
        stripeEventTimestamp,
        livemode: event.livemode,
        checkoutTotal: session.amount_total,
        eventName: 'checkout.session.completed',
      });
    } else if (
      result.skipReason === 'stale_event' &&
      result.isActive &&
      result.appUserId
    ) {
      await recordClaimPayment({
        appUserId: result.appUserId,
        userId,
        subscriptionId: subscription.id,
        acquisitionId: extractCheckoutCorrelation(session.metadata)
          .acquisitionId,
        stripeEventTimestamp,
        eventName: 'checkout.session.completed',
      });
    }

    return result;
  }
}

/**
 * Singleton instance of the CheckoutSessionHandler.
 * Use this for handler registration to avoid creating multiple instances.
 */
export const checkoutSessionHandler = new CheckoutSessionHandler();
