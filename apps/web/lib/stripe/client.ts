/**
 * Stripe Client Configuration
 * Server-side only Stripe client initialization
 */

import 'server-only';
import Stripe from 'stripe';
import type { LockedCheckoutExpectation } from '@/lib/billing/price-lock-checkout';
import { cacheQuery, invalidateCache } from '@/lib/db/cache';
import { stripeTransport } from '@/lib/emulate/origins.server';
import { publicEnv } from '@/lib/env-public';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { syntheticPrincipalStripeMetadata } from '@/lib/synthetic/principals';
import {
  type CheckoutCorrelation,
  hasCheckoutCorrelation,
  toStripeCheckoutCorrelationMetadata,
} from './checkout-correlation';
import type { CheckoutOptions } from './checkout-sessions';
import { assertCheckoutPriceContract } from './price-contract';
import { sellerParams, subscriptionSeller } from './seller';

let stripeSingleton: Stripe | undefined;

function getStripe(): Stripe {
  if (stripeSingleton) {
    return stripeSingleton;
  }

  const stripeSecretKey = env.STRIPE_SECRET_KEY;
  if (!stripeSecretKey) {
    throw new TypeError('Missing STRIPE_SECRET_KEY');
  }

  // Stripe constructor is synchronous - no race condition possible
  // JavaScript is single-threaded, so concurrent calls cannot interleave
  // Worst case: two instances created momentarily, one gets garbage collected
  stripeSingleton = new Stripe(stripeSecretKey, {
    ...stripeTransport(stripeSecretKey),
    appInfo: {
      name: 'Jovie',
      version: '1.0.0',
      url: publicEnv.NEXT_PUBLIC_PROFILE_URL,
    },
    typescript: true,
    timeout: 10000,
    maxNetworkRetries: 3,
  });

  return stripeSingleton;
}

export const stripe = new Proxy({} as Stripe, {
  get(_target, prop: keyof Stripe) {
    return getStripe()[prop];
  },
});

function escapeStripeSearchValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

/**
 * Get or create a Stripe customer for a user
 * Idempotent operation - safe to call multiple times
 * Results are cached for 1 hour to reduce Stripe API calls
 */
export async function getOrCreateCustomer(
  userId: string,
  email: string,
  name?: string,
  options?: CheckoutOptions
): Promise<Stripe.Customer> {
  const idempotencyKey = `customer:create:${userId}`;
  return cacheQuery(
    `stripe:customer:${userId}`,
    async () => {
      try {
        const stripeClient = getStripe();
        // Prefer an explicit metadata match to avoid cross-account collisions.
        const existingByUserId = await stripeClient.customers.search(
          {
            query: `metadata['clerk_user_id']:'${escapeStripeSearchValue(userId)}'`,
            limit: 1,
          },
          ...(options ? [options()] : [])
        );

        if (existingByUserId.data.length > 0) return existingByUserId.data[0];

        // Fallback: attempt to claim a legacy customer by email only if it looks like
        // an unclaimed Jovie-created record.
        const trimmedEmail = email.trim();
        if (trimmedEmail.length > 0) {
          const existingByEmail = await stripeClient.customers.search(
            {
              query: `email:'${escapeStripeSearchValue(trimmedEmail)}'`,
              limit: 5,
            },
            ...(options ? [options()] : [])
          );

          const unclaimed = existingByEmail.data.filter(customer => {
            const clerkUserId = customer.metadata?.clerk_user_id;
            if (typeof clerkUserId === 'string' && clerkUserId.length > 0) {
              return false;
            }
            const createdVia = customer.metadata?.created_via;
            return createdVia === 'jovie_app';
          });

          if (unclaimed.length === 1) {
            const customer = unclaimed[0];
            const updated = await stripeClient.customers.update(
              customer.id,
              {
                metadata: {
                  ...customer.metadata,
                  clerk_user_id: userId,
                  created_via: 'jovie_app',
                },
              },
              ...(options ? [options()] : [])
            );
            return updated;
          }
        }

        // If no customer found, create a new one
        // Synthetic principals (JOV-7697) are marked so revenue reads treat
        // their purchases as proof-of-path, never customer revenue.
        const customer = await stripeClient.customers.create(
          {
            email,
            name,
            metadata: {
              clerk_user_id: userId,
              created_via: 'jovie_app',
              ...syntheticPrincipalStripeMetadata(email),
            },
          },
          // Search is eventually consistent. Cold concurrent requests and
          // retries after a failed DB write must reuse the same customer.
          { ...options?.(), idempotencyKey }
        );

        return customer;
      } catch (error) {
        captureError('Error creating/retrieving Stripe customer', error, {
          userId,
          email,
          idempotencyKey,
        });
        if (options) throw error;
        throw new Error('Failed to create or retrieve customer');
      }
    },
    { ttlSeconds: 3600 } // Cache for 1 hour
  );
}

/**
 * Invalidate Stripe customer cache for a specific user.
 * Call this after creating or updating a customer in Stripe to ensure
 * fresh data on subsequent lookups.
 *
 * @param userId - The user's Clerk ID
 */
export async function invalidateStripeCustomerCache(
  userId: string
): Promise<void> {
  await invalidateCache(`stripe:customer:${userId}`);
}

/**
 * Create a checkout session for subscription
 */
export async function createCheckoutSession({
  customerId,
  priceId,
  plan,
  userId,
  successUrl,
  cancelUrl,
  idempotencyKey,
  referralCode,
  correlation,
  lockedPrice,
  returnChatThreadId,
  options,
  priceCheck,
  sourceKey,
}: {
  customerId: string;
  priceId: string;
  /** The person's price lock; Stripe's price must match it, not the list. */
  lockedPrice?: LockedCheckoutExpectation;
  plan?: string;
  userId: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey?: string;
  referralCode?: string;
  correlation?: CheckoutCorrelation;
  returnChatThreadId?: string;
  options?: CheckoutOptions;
  priceCheck?: Promise<void>;
  sourceKey?: string;
}): Promise<Stripe.Checkout.Session> {
  try {
    const stripeClient = getStripe();
    await (priceCheck ??
      assertCheckoutPriceContract(
        priceId,
        id => stripeClient.prices.retrieve(id),
        lockedPrice
      ));
    const seller = subscriptionSeller();
    // A retry after a change of seller is a different sale to Stripe.
    const sellerKey = seller === 'link' ? ':link' : '';
    const requestOptions: Stripe.RequestOptions | undefined = idempotencyKey
      ? { ...options?.(), idempotencyKey: idempotencyKey + sellerKey }
      : undefined;
    const correlationMetadata = hasCheckoutCorrelation(correlation)
      ? toStripeCheckoutCorrelationMetadata(correlation)
      : {};
    const session = await stripeClient.checkout.sessions.create(
      {
        customer: customerId,
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: successUrl,
        cancel_url: cancelUrl,

        // Add metadata for tracking
        metadata: {
          clerk_user_id: userId,
          ...(sourceKey ? { checkout_source: sourceKey } : {}),
          ...(plan ? { plan } : {}),
          ...(referralCode ? { referral_code: referralCode } : {}),
          ...correlationMetadata,
          ...(returnChatThreadId
            ? { return_chat_thread_id: returnChatThreadId }
            : {}),
        },

        // Subscription settings
        subscription_data: {
          metadata: {
            clerk_user_id: userId,
            ...(plan ? { plan } : {}),
            ...(referralCode ? { referral_code: referralCode } : {}),
            ...correlationMetadata,
          },
        },

        // Billing settings
        allow_promotion_codes: true,
        // Who sells it, and with that who adds the tax
        ...sellerParams(seller),
      },
      requestOptions
    );

    return session;
  } catch (error) {
    const stripeError = error as {
      type?: string;
      message?: string;
      code?: string;
      param?: string;
      requestId?: string;
      statusCode?: number;
    };

    if (stripeError && typeof stripeError === 'object' && stripeError.message) {
      captureError('Error creating checkout session', error, {
        type: stripeError.type,
        message: stripeError.message,
        code: stripeError.code,
        param: stripeError.param,
        requestId: stripeError.requestId,
        statusCode: stripeError.statusCode,
        customerId,
        priceId,
        userId,
      });
      if (options) throw error;
      throw new Error(stripeError.message);
    }

    captureError('Error creating checkout session', error, {
      customerId,
      priceId,
      userId,
    });
    throw new Error('Failed to create checkout session');
  }
}

/**
 * Create a billing portal session for customer management
 */
export async function createBillingPortalSession({
  customerId,
  returnUrl,
  options,
}: {
  customerId: string;
  returnUrl: string;
  options?: CheckoutOptions;
}): Promise<Stripe.BillingPortal.Session> {
  try {
    const session = await getStripe().billingPortal.sessions.create(
      {
        customer: customerId,
        return_url: returnUrl,
      },
      ...(options ? [options()] : [])
    );

    return session;
  } catch (error) {
    captureError('Error creating billing portal session', error, {
      customerId,
    });
    throw new Error('Failed to create billing portal session');
  }
}

/**
 * Get subscription details for a customer
 */
export async function getCustomerSubscription(
  customerId: string
): Promise<Stripe.Subscription | null> {
  try {
    const subscriptions = await getStripe().subscriptions.list({
      customer: customerId,
      status: 'active',
      limit: 1,
    });

    return subscriptions.data[0] || null;
  } catch (error) {
    captureError('Error retrieving customer subscription', error, {
      customerId,
    });
    return null;
  }
}

/**
 * Schedule a subscription to cancel at the end of the current billing period.
 *
 * Industry-norm cancel UX: the user keeps Pro access through the period they
 * already paid for, and Stripe auto-cancels at `current_period_end`. The
 * `customer.subscription.updated` webhook fires immediately with
 * `cancel_at_period_end: true`, and `customer.subscription.deleted` fires at
 * the period boundary when access is revoked.
 *
 * @see JOV-2180 — subset #1 (cancel period-end)
 */
export async function cancelSubscription(
  subscriptionId: string
): Promise<Stripe.Subscription> {
  try {
    const subscription = await getStripe().subscriptions.update(
      subscriptionId,
      { cancel_at_period_end: true }
    );
    return subscription;
  } catch (error) {
    captureError('Error scheduling subscription cancellation', error, {
      subscriptionId,
    });
    throw new Error('Failed to cancel subscription');
  }
}

/**
 * Get upcoming invoice for a subscription
 */
export async function getUpcomingInvoice(
  customerId: string
): Promise<Stripe.Invoice | null> {
  try {
    // Use createPreview to fetch an upcoming invoice preview in this SDK version
    const resp = await getStripe().invoices.createPreview({
      customer: customerId,
    });
    return resp;
  } catch (error) {
    captureError('Error retrieving upcoming invoice', error, { customerId });
    return null;
  }
}
