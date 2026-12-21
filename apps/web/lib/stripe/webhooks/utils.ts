/**
 * Stripe Webhook Utility Functions
 *
 * Shared utility functions for Stripe webhook event processing.
 * These functions are used by multiple webhook handlers for common operations
 * like extracting IDs, converting timestamps, and managing cache.
 */

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import type Stripe from 'stripe';

import { APP_ROUTES } from '@/constants/routes';
import { BILLING_STATUS_CACHE_KEY_PREFIX } from '@/lib/billing/status-cache';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { bumpBillingStatusCacheGeneration } from '@/lib/entitlements/billing-status-cache-generation';
import { getRedis } from '@/lib/redis';

function hasStringId(value: unknown): value is { id: string } {
  if (!value || typeof value !== 'object') {
    return false;
  }

  return 'id' in value && typeof value.id === 'string' && value.id.length > 0;
}

/**
 * Safely extract the Stripe object ID from a webhook event.
 *
 * Stripe webhook events always have a data.object with an 'id' field.
 * This function safely extracts it with proper type checking.
 *
 * @param event - The Stripe webhook event
 * @returns The object ID if present, null otherwise
 *
 * @example
 * ```ts
 * const event: Stripe.Event = { ... };
 * const objectId = getStripeObjectId(event);
 * // objectId might be 'sub_123abc' for subscription events
 * ```
 */
export function getStripeObjectId(event: Stripe.Event): string | null {
  if (hasStringId(event.data?.object)) {
    return event.data.object.id;
  }

  return null;
}

/**
 * Convert a Stripe Unix timestamp to a JavaScript Date object.
 *
 * Stripe uses Unix timestamps (seconds since epoch) in their events.
 * JavaScript Date expects milliseconds, so we multiply by 1000.
 *
 * @param timestamp - Unix timestamp from Stripe (seconds since epoch)
 * @returns JavaScript Date object
 *
 * @example
 * ```ts
 * const stripeTimestamp = 1640000000; // 2021-12-20T06:13:20.000Z
 * const date = stripeTimestampToDate(stripeTimestamp);
 * // date.toISOString() === '2021-12-20T06:13:20.000Z'
 * ```
 */
export function stripeTimestampToDate(timestamp: number): Date {
  return new Date(timestamp * 1000);
}

/**
 * Safely extract customer ID from Stripe objects.
 *
 * Stripe customer fields can be:
 * - A string ID (e.g., 'cus_123abc')
 * - An expanded Customer object with an 'id' field
 * - A DeletedCustomer object with an 'id' field
 * - null
 *
 * This function handles all cases safely.
 *
 * @param customer - Customer field from a Stripe object (string, object, or null)
 * @returns The customer ID string if extractable, null otherwise
 *
 * @example
 * ```ts
 * // String case
 * getCustomerId('cus_123abc'); // 'cus_123abc'
 *
 * // Expanded object case
 * getCustomerId({ id: 'cus_123abc', email: 'test@example.com' }); // 'cus_123abc'
 *
 * // Null case
 * getCustomerId(null); // null
 * ```
 */
export function getCustomerId(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null
): string | null {
  if (!customer) return null;
  if (typeof customer === 'string') return customer;
  if ('id' in customer && typeof customer.id === 'string') return customer.id;
  return null;
}

/**
 * Extract a Stripe object ID from a string or expanded object.
 */
export function extractStripeObjectId(value: unknown): string | null {
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (hasStringId(value)) {
    return value.id;
  }
  return null;
}

/**
 * Extract the subscription ID from a Stripe invoice.
 *
 * Stripe SDK v20 moved the subscription reference from the top-level
 * `invoice.subscription` field to `invoice.parent.subscription_details.subscription`.
 * Check the new location first and fall back to the legacy field.
 */
export function extractSubscriptionIdFromInvoice(
  invoice: Stripe.Invoice
): string | null {
  const parent = invoice.parent;
  if (parent?.subscription_details?.subscription) {
    return extractStripeObjectId(parent.subscription_details.subscription);
  }

  return extractStripeObjectId(Reflect.get(invoice, 'subscription'));
}

/**
 * A charge is fully refunded when Stripe marks it refunded or the refunded
 * amount covers the original charge. Partial refunds stay paid.
 */
export function isFullyRefundedCharge(
  charge: Pick<Stripe.Charge, 'refunded' | 'amount' | 'amount_refunded'>
): boolean {
  if (charge.refunded) {
    return true;
  }

  const amount = charge.amount ?? 0;
  const amountRefunded = charge.amount_refunded ?? 0;
  return amount > 0 && amountRefunded >= amount;
}

/**
 * True when this invoice is the subscription's current latest invoice.
 * Historical goodwill refunds of older invoices must not revoke Pro.
 */
export function isLatestSubscriptionInvoice(
  invoice: Pick<Stripe.Invoice, 'id'>,
  subscription: {
    readonly latest_invoice: string | Pick<Stripe.Invoice, 'id'> | null;
  }
): boolean {
  const latestInvoiceId = extractStripeObjectId(subscription.latest_invoice);
  return latestInvoiceId !== null && latestInvoiceId === invoice.id;
}

/**
 * Fallback: Look up Clerk user ID by Stripe customer ID.
 *
 * Used when subscription/session metadata is missing the clerk_user_id.
 * This can happen with:
 * - Old subscriptions created before metadata was added
 * - Metadata accidentally removed
 * - Subscriptions created through the Stripe dashboard
 *
 * Security Note: This function logs warnings but does NOT log the Stripe
 * customer ID as it's considered PII.
 *
 * @param stripeCustomerId - The Stripe customer ID to look up
 * @returns The Clerk user ID if found, null otherwise
 *
 * @example
 * ```ts
 * const userId = await getUserIdFromStripeCustomer('cus_123abc');
 * if (userId) {
 *   // Process webhook for this user
 * }
 * ```
 */
export async function getUserIdFromStripeCustomer(
  stripeCustomerId: string
): Promise<string | null> {
  // Let DB errors propagate so the webhook returns 5xx and Stripe retries.
  // Only return null for a genuine "user not found" (no matching row).
  const [user] = await db
    .select({ id: users.id, clerkId: users.clerkId })
    .from(users)
    .where(eq(users.stripeCustomerId, stripeCustomerId))
    .limit(1);

  return user?.clerkId || user?.id || null;
}

/**
 * Check if a Stripe subscription is currently active.
 *
 * A subscription is considered active if its status is either:
 * - 'active' - Subscription is active and paid
 * - 'trialing' - Subscription is in trial period (free access)
 *
 * Used for determining user access and billing states.
 *
 * @param status - The Stripe subscription status
 * @returns true if subscription is active or trialing, false otherwise
 *
 * @example
 * ```ts
 * const subscription: Stripe.Subscription = { status: 'active', ... };
 * if (isActiveSubscription(subscription.status)) {
 *   // Grant user access
 * }
 * ```
 */
export function isActiveSubscription(
  status: Stripe.Subscription.Status
): boolean {
  return status === 'active' || status === 'trialing';
}

/**
 * Invalidate client-side billing cache by triggering Next.js revalidation.
 *
 * This revalidates the paths that display billing information, causing
 * clients to fetch fresh data on their next request. Called after any
 * billing status change to ensure users see accurate subscription state.
 *
 * Revalidated paths:
 * - /app/dashboard - Main dashboard with billing status
 * - /billing - Billing management page
 * - /app/settings - User settings with plan info
 *
 * @returns Promise that resolves when cache invalidation is complete
 *
 * @example
 * ```ts
 * // After updating subscription status
 * await updateUserBillingStatus({ ... });
 * await invalidateBillingCache();
 * ```
 */
export async function invalidateBillingCache(userId?: string): Promise<void> {
  // Revalidate the dashboard and any pages that display billing info
  revalidatePath(APP_ROUTES.DASHBOARD);
  revalidatePath(APP_ROUTES.BILLING);
  revalidatePath(APP_ROUTES.SETTINGS);

  if (!userId) {
    return;
  }

  const redis = getRedis();
  if (!redis) {
    return;
  }

  // Bump first: a /api/billing/status read that started before this billing
  // write may still SET its old snapshot after the DEL below. The generation
  // bump makes every reader reject that snapshot.
  await bumpBillingStatusCacheGeneration(userId).catch(() => undefined);
  await redis
    .del(`${BILLING_STATUS_CACHE_KEY_PREFIX}${userId}`)
    .catch(() => undefined);
}
