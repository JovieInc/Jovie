/**
 * Base Subscription Handler
 *
 * Abstract base class for webhook handlers that process subscription-related events.
 * Provides shared subscription processing logic for determining billing status updates.
 *
 * Usage:
 * - Extend this class for subscription-related handlers
 * - Call processSubscription() for consistent subscription state handling
 * - Override handle() to implement event-specific logic
 */

import type Stripe from 'stripe';

import { captureCriticalError } from '@/lib/error-tracking';
import { getDeployedBuildInfo } from '@/lib/observability/build-info';
import {
  type CheckoutCorrelation,
  extractCheckoutCorrelation,
  hasCheckoutCorrelation,
  mergeCheckoutCorrelation,
  toCheckoutCorrelationReceiptFields,
} from '@/lib/stripe/checkout-correlation';
import {
  type BillingAuditEventType,
  type BillingSkipReason,
  updateUserBillingStatus,
} from '@/lib/stripe/customer-sync';
import {
  resolvePlanFromPriceIds,
  subscriptionPriceIds,
} from '@/lib/stripe/subscription-plan';
import {
  ownerNotFoundError,
  StripeReconciliationRequiredError,
} from '@/lib/stripe/webhooks/reconciliation';

import type {
  HandlerResult,
  SupportedEventType,
  WebhookHandler,
} from './types';
import { getCustomerId, isActiveSubscription } from './utils';

/**
 * Result of processing a subscription for billing status.
 * Extends HandlerResult with additional subscription-specific context.
 */
export interface ProcessSubscriptionResult extends HandlerResult {
  /** Canonical app `users.id` resolved from legacy or Better Auth metadata. */
  appUserId?: string;

  /** The plan that was assigned (if subscription is active) */
  plan?: string;

  /** Whether the subscription is currently active */
  isActive?: boolean;

  /** Structured reason when updateUserBillingStatus skipped mutating users. */
  skipReason?: BillingSkipReason;

  /** Durable checkout correlation recovered from session/subscription metadata. */
  correlation?: CheckoutCorrelation;
}

/**
 * Options for processing a subscription.
 */
export interface ProcessSubscriptionOptions {
  /** The Stripe subscription object to process */
  subscription: Stripe.Subscription;

  /** The Clerk user ID to update */
  userId: string;

  /** Stripe event ID for idempotency and audit logging */
  stripeEventId: string;

  /** When the Stripe event was created (for event ordering) */
  stripeEventTimestamp: Date;

  /** The type of event that triggered this processing */
  eventType: BillingAuditEventType;

  /** Session-level correlation; subscription metadata fills any gaps. */
  correlation?: CheckoutCorrelation;

  /** Authoritative payment facts from the triggering Stripe object. */
  paymentFacts?: Readonly<Record<string, unknown>>;

  /** Set from the verified event for subscription lifecycle processing. */
  checkTestSubscriptionOwner?: boolean;
}

/**
 * Abstract base class for subscription-related webhook handlers.
 *
 * Provides shared logic for processing subscription state changes and
 * updating user billing status accordingly. Concrete handlers should
 * extend this class and implement the handle() method.
 *
 * @example
 * ```ts
 * class SubscriptionHandler extends BaseSubscriptionHandler {
 *   readonly eventTypes = ['customer.subscription.updated'] as const;
 *
 *   async handle(context: WebhookContext): Promise<HandlerResult> {
 *     const subscription = context.event.data.object as Stripe.Subscription;
 *     // ... extract userId from metadata or fallback lookup
 *     return this.processSubscription({ ... });
 *   }
 * }
 * ```
 */
export abstract class BaseSubscriptionHandler implements WebhookHandler {
  /**
   * Event types this handler processes.
   * Must be defined by concrete implementations.
   */
  abstract readonly eventTypes: readonly SupportedEventType[];

  /**
   * Handle a webhook event.
   * Must be implemented by concrete handlers.
   */
  abstract handle(context: {
    event: Stripe.Event;
    stripeEventId: string;
    stripeEventTimestamp: Date;
  }): Promise<HandlerResult>;

  /**
   * Process a subscription and update user billing status.
   *
   * This method encapsulates the core logic for determining whether a subscription
   * grants pro access and updating the user's billing state accordingly:
   *
   * 1. Checks if subscription is active (status: 'active' or 'trialing')
   * 2. If not active: Downgrades user (isPro = false)
   * 3. If active: Validates price ID, looks up plan, upgrades user (isPro = true)
   *
   * Error Handling:
   * - Throws on unrecoverable errors (missing price ID)
   * - Throws StripeReconciliationRequiredError for unknown price IDs. The
   *   route acknowledges the delivery only after durably marking the stored
   *   event needs_reconciliation; replay grants it once the price is mapped
   * - Returns error result on billing update failures
   *
   * @param options - Processing options including subscription, user ID, and event metadata
   * @returns Promise resolving to the processing result
   * @throws If price ID is missing
   */
  protected resolveCheckoutCorrelation(
    subscription: Stripe.Subscription,
    sessionCorrelation?: CheckoutCorrelation
  ): CheckoutCorrelation | undefined {
    const correlation = mergeCheckoutCorrelation(
      sessionCorrelation,
      extractCheckoutCorrelation(subscription.metadata)
    );
    return hasCheckoutCorrelation(correlation) ? correlation : undefined;
  }

  protected async processSubscription(
    options: ProcessSubscriptionOptions
  ): Promise<ProcessSubscriptionResult> {
    const {
      subscription,
      userId,
      stripeEventId,
      stripeEventTimestamp,
      eventType,
      paymentFacts,
      checkTestSubscriptionOwner,
    } = options;
    const correlation = this.resolveCheckoutCorrelation(
      subscription,
      options.correlation
    );

    // Determine if subscription is active
    const isActive = isActiveSubscription(subscription.status);

    if (!isActive) {
      // Subscription is not active, downgrade user
      return this.handleInactiveSubscription(
        subscription,
        userId,
        stripeEventId,
        stripeEventTimestamp,
        eventType,
        correlation,
        paymentFacts
      );
    }

    // Subscription is active, upgrade user
    return this.handleActiveSubscription(
      subscription,
      userId,
      stripeEventId,
      stripeEventTimestamp,
      eventType,
      correlation,
      paymentFacts,
      checkTestSubscriptionOwner
    );
  }

  /**
   * Handle an inactive subscription by downgrading the user.
   *
   * @private
   */
  private async handleInactiveSubscription(
    subscription: Stripe.Subscription,
    userId: string,
    stripeEventId: string,
    stripeEventTimestamp: Date,
    eventType: BillingAuditEventType,
    correlation?: CheckoutCorrelation,
    paymentFacts?: Readonly<Record<string, unknown>>
  ): Promise<ProcessSubscriptionResult> {
    // Determine the appropriate event type for downgrade
    const downgradeEventType: BillingAuditEventType =
      eventType === 'payment_failed'
        ? 'payment_failed'
        : 'subscription_downgraded';

    const customerId = getCustomerId(subscription.customer);
    const result = await updateUserBillingStatus({
      clerkUserId: userId,
      isPro: false,
      stripeCustomerId: customerId ?? undefined,
      stripeSubscriptionId: null,
      expectedSubscriptionId: subscription.id,
      stripePriceId: null,
      stripeEventId,
      stripeEventTimestamp,
      eventType: downgradeEventType,
      source: 'webhook',
      metadata: {
        subscriptionStatus: subscription.status,
        ...toCheckoutCorrelationReceiptFields(correlation),
        ...paymentFacts,
        // Runtime identity is server-observed; external Stripe facts cannot supply it.
        webhookRuntime: await getDeployedBuildInfo(),
      },
    });

    if (result.userNotFound) {
      throw ownerNotFoundError(`Failed to downgrade user: ${result.error}`, {
        customerId: customerId ?? null,
        subscriptionId: subscription.id,
        subscriptionStatus: subscription.status,
        userId,
      });
    }

    if (!result.success && !result.skipped) {
      await captureCriticalError(
        'Failed to downgrade inactive subscription',
        new Error(result.error || 'Unknown error'),
        {
          userId,
          subscriptionStatus: subscription.status,
          route: '/api/stripe/webhooks',
        }
      );
      throw new Error(`Failed to downgrade user: ${result.error}`);
    }

    return {
      success: true,
      appUserId: result.appUserId,
      isActive: false,
      skipped: result.skipped,
      skipReason: result.skipReason,
      reason: result.reason,
      ...(correlation ? { correlation } : {}),
    };
  }

  /**
   * Handle an active subscription by upgrading the user.
   *
   * @private
   * @throws StripeReconciliationRequiredError when no item price maps to a plan
   * @throws If price ID is missing
   */
  private async handleActiveSubscription(
    subscription: Stripe.Subscription,
    userId: string,
    stripeEventId: string,
    stripeEventTimestamp: Date,
    eventType: BillingAuditEventType,
    correlation?: CheckoutCorrelation,
    paymentFacts?: Readonly<Record<string, unknown>>,
    checkTestSubscriptionOwner?: boolean
  ): Promise<ProcessSubscriptionResult> {
    // Resolve the plan from any subscription item. A subscription can carry
    // more than one item (an add-on next to the plan), so the first item is
    // not necessarily the plan price.
    const priceIds = subscriptionPriceIds(subscription);
    if (priceIds.length === 0) {
      await captureCriticalError(
        'No price ID found in subscription',
        new Error('Missing price ID'),
        {
          userId,
          route: '/api/stripe/webhooks',
        }
      );
      throw new Error('No price ID in subscription');
    }

    const resolved = resolvePlanFromPriceIds(priceIds);
    const customerId = getCustomerId(subscription.customer);
    if (!resolved) {
      const context = {
        customerId,
        priceIds,
        subscriptionId: subscription.id,
        subscriptionStatus: subscription.status,
        userId,
      };

      if (checkTestSubscriptionOwner) {
        const { fetchUserBillingDataByIdentity } = await import(
          '@/lib/stripe/customer-sync/queries'
        );
        const owner = await fetchUserBillingDataByIdentity({
          userIdentity: userId,
          fields: ['id'],
          stripeSubscription: { customerId, subscriptionId: subscription.id },
        });
        if (!owner.success && owner.error === 'User not found') {
          throw ownerNotFoundError(
            'No billing owner for subscription',
            context
          );
        }
      }

      // A paid, active subscription on a price we cannot map. Never ack and
      // forget it: the route durably marks the stored event
      // needs_reconciliation before any 2xx, and replay grants it once the
      // price is mapped.
      throw new StripeReconciliationRequiredError(
        'unknown_price_id',
        `Unknown price ID: ${priceIds.join(',')}`,
        context
      );
    }
    const { priceId, plan } = resolved;

    // Update user's billing status
    const result = await updateUserBillingStatus({
      clerkUserId: userId,
      isPro: true,
      plan, // Pass the plan type (pro/growth) from price ID
      stripeCustomerId: customerId ?? undefined,
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      stripeEventId,
      stripeEventTimestamp,
      eventType,
      source: 'webhook',
      metadata: {
        priceId,
        subscriptionStatus: subscription.status,
        ...toCheckoutCorrelationReceiptFields(correlation),
        ...paymentFacts,
        // Runtime identity is server-observed; external Stripe facts cannot supply it.
        webhookRuntime: await getDeployedBuildInfo(),
      },
    });

    if (result.userNotFound) {
      throw ownerNotFoundError(
        `Failed to update billing status: ${result.error}`,
        {
          customerId: customerId ?? null,
          priceIds,
          subscriptionId: subscription.id,
          subscriptionStatus: subscription.status,
          userId,
        }
      );
    }

    if (!result.success && !result.skipped) {
      await captureCriticalError(
        'Failed to update user billing status',
        new Error(result.error || 'Unknown error'),
        {
          userId,
          plan,
          route: '/api/stripe/webhooks',
        }
      );
      throw new Error(`Failed to update billing status: ${result.error}`);
    }

    return {
      success: true,
      appUserId: result.appUserId,
      isActive: true,
      plan,
      skipped: result.skipped,
      skipReason: result.skipReason,
      reason: result.reason,
      ...(correlation ? { correlation } : {}),
    };
  }
}
