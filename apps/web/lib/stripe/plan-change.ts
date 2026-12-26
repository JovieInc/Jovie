/**
 * Plan Change Operations
 *
 * Handles subscription plan upgrades and downgrades with proration.
 * Uses Stripe's subscription update API for seamless plan changes.
 *
 * Upgrade Flow:
 * - Immediate switch to new plan
 * - Proration credit for unused portion of current plan
 * - Immediate charge for prorated amount of new plan
 *
 * Downgrade Flow:
 * - Uses cancel_at_period_end + new subscription approach
 * - Or immediate change with proration (configurable)
 */

import { assertTaxBehavior, subscriptionTax } from '@/lib/billing/sales-tax';
import 'server-only';
import type Stripe from 'stripe';

import type { LockedCheckoutExpectation } from '@/lib/billing/price-lock-checkout';
import { captureError } from '@/lib/error-tracking';
import { logger } from '@/lib/utils/logger';

import { stripe } from './client';
import {
  ACTIVE_PRICE_MAPPINGS,
  getActivePriceIds,
  getPriceMappingDetails,
  type PlanType,
} from './config';
import {
  currentSchedulePhase,
  ensureSubscriptionSchedule,
  releasePendingSchedule,
} from './plan-change-schedule';
import { assertCheckoutPriceContract, getPlanDetails } from './price-contract';

const retrievePrice = (id: string) => stripe.prices.retrieve(id);

/**
 * Plan hierarchy for determining upgrade vs downgrade
 * Higher number = higher tier
 */
const PLAN_HIERARCHY: Record<PlanType, number> = {
  free: 0,
  pro: 1,
  max: 2,
};

/**
 * Result of a proration preview
 */
export interface ProrationPreview {
  /** Amount to be charged/credited immediately (in cents) */
  immediateAmount: number;
  /** Currency code (e.g., 'usd') */
  currency: string;
  /** Description of the proration */
  description: string;
  /** Whether this is an upgrade (true) or downgrade (false) */
  isUpgrade: boolean;
  /** Current plan details */
  currentPlan: {
    name: string;
    priceId: string;
    interval: 'month' | 'year';
  };
  /** New plan details */
  newPlan: {
    name: string;
    priceId: string;
    interval: 'month' | 'year';
  };
  /** When the change takes effect */
  effectiveDate: Date;
  /** Line items for the proration */
  lineItems: Array<{
    description: string;
    amount: number;
    quantity: number;
  }>;
}

/**
 * Options for previewing a plan change
 */
export interface PreviewPlanChangeOptions {
  /** Stripe customer ID */
  customerId: string;
  /** Target price ID for the new plan */
  newPriceId: string;
  lockedPrice?: LockedCheckoutExpectation;
}

/**
 * Options for executing a plan change
 */
export interface ExecutePlanChangeOptions {
  /** Stripe subscription ID */
  subscriptionId: string;
  /** Target price ID for the new plan */
  newPriceId: string;
  lockedPrice?: LockedCheckoutExpectation;
  /** Whether to prorate (default: true for upgrades, false for downgrades) */
  prorate?: boolean;
}

/**
 * Result of executing a plan change
 */
export interface PlanChangeResult {
  success: boolean;
  subscription?: Stripe.Subscription;
  error?: string;
  /** True if the change is scheduled for the end of billing period */
  isScheduledChange: boolean;
  /** When the new plan takes effect */
  effectiveDate: Date;
}

/**
 * Subscription with period fields we need (Stripe SDK types vary by version)
 */
interface SubscriptionWithPeriod extends Stripe.Subscription {
  current_period_end: number;
  current_period_start: number;
}

/**
 * Since the 2025-03-31 API, billing periods live on subscription items; the
 * pinned 2026-08-26.dahlia API has no top-level period at all. Read the legacy
 * top-level fields first, then the first item, so plan changes still resolve.
 */
function withSubscriptionPeriod(
  subscription: Stripe.Subscription
): SubscriptionWithPeriod | null {
  const item = subscription.items?.data?.[0];
  const periodEnd =
    Reflect.get(subscription, 'current_period_end') ??
    (item ? Reflect.get(item, 'current_period_end') : undefined);
  const periodStart =
    Reflect.get(subscription, 'current_period_start') ??
    (item ? Reflect.get(item, 'current_period_start') : undefined);

  if (typeof periodEnd !== 'number' || typeof periodStart !== 'number') {
    return null;
  }
  return {
    ...subscription,
    current_period_end: periodEnd,
    current_period_start: periodStart,
  };
}

/**
 * Get the active subscription for a customer
 */
export async function getActiveSubscription(
  customerId: string
): Promise<SubscriptionWithPeriod | null> {
  try {
    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: 'active',
      limit: 1,
      expand: ['data.items.data.price'],
    });

    const listed = subscriptions.data[0];
    if (!listed) return null;

    const sub = withSubscriptionPeriod(listed);
    if (!sub) {
      logger.warn('Subscription missing period fields', {
        customerId,
        subscriptionId: listed.id,
      });
      return null;
    }

    return sub;
  } catch (error) {
    captureError('Error fetching active subscription', error, { customerId });
    return null;
  }
}

/**
 * Determine if a plan change is an upgrade or downgrade
 */
export function isPlanUpgrade(
  currentPlan: PlanType,
  newPlan: PlanType
): boolean {
  return PLAN_HIERARCHY[newPlan] > PLAN_HIERARCHY[currentPlan];
}

/**
 * Determine if switching billing intervals (monthly <-> yearly)
 */
export function isIntervalChange(
  currentInterval: 'month' | 'year',
  newInterval: 'month' | 'year'
): boolean {
  return currentInterval !== newInterval;
}

/**
 * Preview the proration for a plan change
 *
 * Uses Stripe's invoice preview to calculate the exact proration amounts
 * before executing the change.
 */
export async function previewPlanChange(
  options: PreviewPlanChangeOptions
): Promise<ProrationPreview | null> {
  const { customerId, newPriceId, lockedPrice } = options;

  try {
    const activePriceIds = getActivePriceIds();
    if (!lockedPrice && !activePriceIds.includes(newPriceId)) {
      logger.warn('Invalid price ID for plan change preview', { newPriceId });
      return null;
    }

    await assertCheckoutPriceContract(
      newPriceId,
      retrievePrice,
      lockedPrice,
      stripe
    );

    // Get current subscription
    const subscription = await getActiveSubscription(customerId);
    if (!subscription) {
      logger.warn('No active subscription for plan change preview', {
        customerId,
      });
      return null;
    }

    // Get current subscription item and price
    const currentItem = subscription.items.data[0];
    if (!currentItem?.price?.id) {
      logger.warn('Subscription has no price item', {
        subscriptionId: subscription.id,
      });
      return null;
    }

    await assertTaxBehavior(currentItem.price, stripe);
    const currentPriceId = currentItem.price.id;
    const currentPriceDetails = getPriceMappingDetails(currentPriceId);
    const newPriceDetails = getPlanDetails(newPriceId, lockedPrice);

    if (!currentPriceDetails || !newPriceDetails) {
      logger.warn('Cannot find price details for plan change', {
        currentPriceId,
        newPriceId,
      });
      return null;
    }

    // Check if this is an upgrade or downgrade
    const isUpgrade = isPlanUpgrade(
      currentPriceDetails.plan,
      newPriceDetails.plan
    );

    // Calculate proration using Stripe's invoice preview
    const previewInvoice = await stripe.invoices.createPreview({
      ...subscriptionTax(),
      customer: customerId,
      subscription: subscription.id,
      subscription_details: {
        items: [
          {
            id: currentItem.id,
            price: newPriceId,
          },
        ],
        proration_behavior: isUpgrade ? 'create_prorations' : 'none',
        proration_date: Math.floor(Date.now() / 1000),
      },
    });

    // Calculate immediate amount (for upgrades) or 0 (for downgrades)
    const immediateAmount = isUpgrade ? previewInvoice.amount_due : 0;

    // Extract line items for transparency
    const lineItems =
      previewInvoice.lines?.data.map(line => ({
        description: line.description || 'Plan change',
        amount: line.amount,
        quantity: line.quantity || 1,
      })) || [];

    // Calculate effective date using period end from subscription
    const periodEndMs = subscription.current_period_end * 1000;
    const effectiveDate = isUpgrade
      ? new Date() // Upgrades are immediate
      : new Date(periodEndMs); // Downgrades at period end

    return {
      immediateAmount,
      currency: previewInvoice.currency,
      description: isUpgrade
        ? `Upgrade to ${newPriceDetails.description}`
        : `Downgrade to ${newPriceDetails.description} (effective ${effectiveDate.toLocaleDateString()})`,
      isUpgrade,
      currentPlan: {
        name: currentPriceDetails.description,
        priceId: currentPriceId,
        interval: currentPriceDetails.interval,
      },
      newPlan: {
        name: newPriceDetails.description,
        priceId: newPriceId,
        interval: newPriceDetails.interval,
      },
      effectiveDate,
      lineItems,
    };
  } catch (error) {
    captureError('Error previewing plan change', error, {
      customerId,
      newPriceId,
    });
    return null;
  }
}

/**
 * Execute a plan change (upgrade or downgrade)
 *
 * - Upgrades: Immediate switch with proration
 * - Downgrades: Can be immediate or scheduled via billing_cycle_anchor
 */
export async function executePlanChange(
  options: ExecutePlanChangeOptions
): Promise<PlanChangeResult> {
  const { subscriptionId, newPriceId, prorate, lockedPrice } = options;

  try {
    // Validate new price ID
    const activePriceIds = getActivePriceIds();
    if (!lockedPrice && !activePriceIds.includes(newPriceId)) {
      return {
        success: false,
        error: 'Invalid price ID',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    await assertCheckoutPriceContract(
      newPriceId,
      retrievePrice,
      lockedPrice,
      stripe
    );

    // Get current subscription with expanded price data
    const subscriptionRaw = await stripe.subscriptions.retrieve(
      subscriptionId,
      {
        expand: ['items.data.price'],
      }
    );
    const subscription = withSubscriptionPeriod(subscriptionRaw);
    if (!subscription) {
      return {
        success: false,
        error: 'Subscription payload missing billing period fields',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    if (subscription?.status !== 'active') {
      return {
        success: false,
        error: 'No active subscription found',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    // Get current subscription item
    const currentItem = subscription.items.data[0];
    if (!currentItem?.price?.id) {
      return {
        success: false,
        error: 'Subscription has no price item',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    await assertTaxBehavior(currentItem.price, stripe);
    const currentPriceId = currentItem.price.id;
    const currentPriceDetails = getPriceMappingDetails(currentPriceId);
    const newPriceDetails = getPlanDetails(newPriceId, lockedPrice);

    if (!currentPriceDetails || !newPriceDetails) {
      return {
        success: false,
        error: 'Cannot determine plan details',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    // Check if same plan
    if (currentPriceId === newPriceId) {
      return {
        success: false,
        error: 'Already on this plan',
        isScheduledChange: false,
        effectiveDate: new Date(),
      };
    }

    // Determine if upgrade or downgrade
    const isUpgrade = isPlanUpgrade(
      currentPriceDetails.plan,
      newPriceDetails.plan
    );

    // Also consider interval changes (yearly to monthly is a "downgrade" in value)
    const isIntervalDowngrade =
      currentPriceDetails.plan === newPriceDetails.plan &&
      currentPriceDetails.interval === 'year' &&
      newPriceDetails.interval === 'month';

    const shouldProrate = prorate ?? isUpgrade;
    const isScheduledChange = !isUpgrade || isIntervalDowngrade;

    logger.info('Executing plan change', {
      subscriptionId,
      currentPlan: currentPriceDetails.description,
      newPlan: newPriceDetails.description,
      isUpgrade,
      isScheduledChange,
      shouldProrate,
    });

    const periodEndMs = subscription.current_period_end * 1000;
    const effectiveDate = isScheduledChange
      ? new Date(periodEndMs)
      : new Date();

    let updatedSubscription: Stripe.Subscription;

    if (isScheduledChange) {
      // For downgrades (plan-tier or interval), use a subscription schedule
      // so the change applies at period end AND is cancellable via
      // cancelScheduledPlanChange(). Direct subscription.update would take
      // effect immediately and leave nothing for us to cancel.

      // Create a schedule from the existing subscription if one doesn't
      // already exist. Stripe's `from_subscription` seeds phase[0] from the
      // current subscription; we append a new phase with the target price.
      const scheduleId = await ensureSubscriptionSchedule(
        subscriptionId,
        subscription.schedule
      );

      // Re-read the schedule to get the seeded current phase, then append
      // the downgrade phase. We copy the current phase's items verbatim so
      // the user finishes their paid period on the current plan, and only
      // flip to the new price in the next phase.
      const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
      const currentPhase = currentSchedulePhase(schedule);
      if (!currentPhase) {
        return {
          success: false,
          error: 'Schedule has no current phase',
          isScheduledChange: false,
          effectiveDate: new Date(),
        };
      }

      await stripe.subscriptionSchedules.update(scheduleId, {
        end_behavior: 'release',
        phases: [
          {
            items: currentPhase.items.map(item => ({
              price:
                typeof item.price === 'string' ? item.price : item.price.id,
              quantity: item.quantity,
            })),
            start_date: currentPhase.start_date,
            end_date: currentPhase.end_date,
            ...subscriptionTax(),
            proration_behavior: 'none',
          },
          {
            items: [{ price: newPriceId, quantity: 1 }],
            ...subscriptionTax(),
            proration_behavior: shouldProrate ? 'create_prorations' : 'none',
          },
        ],
        metadata: {
          previous_plan: currentPriceDetails.plan,
          target_plan: newPriceDetails.plan,
          scheduled_at: new Date().toISOString(),
        },
      });

      // Return the underlying subscription (still on the current plan).
      updatedSubscription = await stripe.subscriptions.retrieve(subscriptionId);
    } else {
      // Release a pending scheduled downgrade first so it can't undo this.
      await releasePendingSchedule(subscription.schedule);

      // Immediate change (upgrade). Stripe handles proration automatically.
      updatedSubscription = await stripe.subscriptions.update(subscriptionId, {
        ...subscriptionTax(),
        items: [
          {
            id: currentItem.id,
            price: newPriceId,
          },
        ],
        proration_behavior: shouldProrate ? 'create_prorations' : 'none',
        metadata: {
          ...subscription.metadata,
          previous_plan: currentPriceDetails.plan,
          changed_at: new Date().toISOString(),
        },
      });
    }

    logger.info('Plan change executed successfully', {
      subscriptionId,
      newPlan: newPriceDetails.description,
      isScheduledChange,
      effectiveDate: effectiveDate.toISOString(),
    });

    return {
      success: true,
      subscription: updatedSubscription,
      isScheduledChange,
      effectiveDate,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Failed to change plan';

    captureError('Error executing plan change', error, {
      subscriptionId,
      newPriceId,
    });

    return {
      success: false,
      error: errorMessage,
      isScheduledChange: false,
      effectiveDate: new Date(),
    };
  }
}

/**
 * Cancel a scheduled plan change
 *
 * For downgrades that were scheduled, this reverts to the original plan.
 */
export async function cancelScheduledPlanChange(
  subscriptionId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);

    // Check if there's a pending schedule
    if (!subscription.schedule) {
      return {
        success: false,
        error: 'No scheduled change to cancel',
      };
    }

    const scheduleId =
      typeof subscription.schedule === 'string'
        ? subscription.schedule
        : subscription.schedule.id;

    // Idempotency: if the schedule is already released/canceled, treat this
    // call as a no-op success. Prevents errors on double-clicks and retries.
    const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
    if (schedule.status === 'released' || schedule.status === 'canceled') {
      logger.info('Scheduled plan change already cleared', {
        subscriptionId,
        scheduleId,
        status: schedule.status,
      });
      return { success: true };
    }

    // Release (not cancel): detaches the schedule from the subscription and
    // leaves the subscription running on its current plan. `cancel` would
    // end the subscription, which is not what "cancel downgrade" means.
    await stripe.subscriptionSchedules.release(scheduleId);

    logger.info('Cancelled scheduled plan change', { subscriptionId });

    return { success: true };
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : 'Failed to cancel scheduled change';

    captureError('Error cancelling scheduled plan change', error, {
      subscriptionId,
    });

    return { success: false, error: errorMessage };
  }
}

/**
 * Get available plan upgrade/downgrade options for a customer
 */
export async function getAvailablePlanChanges(customerId: string): Promise<{
  currentPlan: PlanType | null;
  currentPriceId: string | null;
  currentInterval: 'month' | 'year' | null;
  availableChanges: Array<{
    priceId: string;
    plan: PlanType;
    interval: 'month' | 'year';
    amount: number;
    description: string;
    isUpgrade: boolean;
    isIntervalChange: boolean;
  }>;
} | null> {
  try {
    // Handle empty customer ID (no Stripe customer yet)
    if (!customerId) {
      const allOptions = Object.values(ACTIVE_PRICE_MAPPINGS).map(mapping => ({
        priceId: mapping.priceId,
        plan: mapping.plan,
        interval: mapping.interval,
        amount: mapping.amount,
        description: mapping.description,
        isUpgrade: true,
        isIntervalChange: false,
      }));

      const sortedOptions = [...allOptions].sort((a, b) => a.amount - b.amount);

      return {
        currentPlan: 'free',
        currentPriceId: null,
        currentInterval: null,
        availableChanges: sortedOptions,
      };
    }

    const subscription = await getActiveSubscription(customerId);

    if (!subscription) {
      // No subscription - show all options as "upgrades" from free
      const allOptions = Object.values(ACTIVE_PRICE_MAPPINGS).map(mapping => ({
        priceId: mapping.priceId,
        plan: mapping.plan,
        interval: mapping.interval,
        amount: mapping.amount,
        description: mapping.description,
        isUpgrade: true,
        isIntervalChange: false,
      }));

      const sortedOptions = [...allOptions].sort((a, b) => a.amount - b.amount);

      return {
        currentPlan: 'free',
        currentPriceId: null,
        currentInterval: null,
        availableChanges: sortedOptions,
      };
    }

    const currentItem = subscription.items.data[0];
    const currentPriceId = currentItem?.price?.id;

    if (!currentPriceId) {
      return null;
    }

    const currentPriceDetails = getPriceMappingDetails(currentPriceId);
    if (!currentPriceDetails) {
      return null;
    }

    // Never the current plan at another price (legacy prices excluded)
    const { plan, interval } = currentPriceDetails;
    const availableChanges = Object.values(ACTIVE_PRICE_MAPPINGS)
      .filter(m => m.plan !== plan || m.interval !== interval)
      .map(mapping => ({
        priceId: mapping.priceId,
        plan: mapping.plan,
        interval: mapping.interval,
        amount: mapping.amount,
        description: mapping.description,
        isUpgrade: isPlanUpgrade(currentPriceDetails.plan, mapping.plan),
        isIntervalChange: isIntervalChange(interval, mapping.interval),
      }));

    const sortedAvailableChanges = [...availableChanges].sort((a, b) => {
      // Sort: upgrades first, then by amount
      if (a.isUpgrade !== b.isUpgrade) {
        return a.isUpgrade ? -1 : 1;
      }
      return a.amount - b.amount;
    });

    return {
      currentPlan: currentPriceDetails.plan,
      currentPriceId,
      currentInterval: currentPriceDetails.interval,
      availableChanges: sortedAvailableChanges,
    };
  } catch (error) {
    captureError('Error getting available plan changes', error, { customerId });
    return null;
  }
}
