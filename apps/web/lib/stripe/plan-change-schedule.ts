/**
 * Subscription schedule helpers for plan changes.
 *
 * Scheduled downgrades live on a Stripe subscription schedule; upgrades must
 * release any schedule still pending so its next phase can't undo them.
 */

import 'server-only';
import type Stripe from 'stripe';

import { stripe } from './client';

type ScheduleRef = string | Stripe.SubscriptionSchedule | null | undefined;

/**
 * Return the subscription's schedule id, creating a schedule from the
 * subscription if it has none. Stripe's `from_subscription` seeds phase[0]
 * from the current subscription.
 */
export async function ensureSubscriptionSchedule(
  subscriptionId: string,
  schedule: ScheduleRef
): Promise<string> {
  if (schedule) {
    return typeof schedule === 'string' ? schedule : schedule.id;
  }
  const created = await stripe.subscriptionSchedules.create({
    from_subscription: subscriptionId,
  });
  return created.id;
}

/**
 * The phase in force now. An older schedule can still list completed phases
 * first; keep the one in force now (schedule.current_phase), not phases[0].
 */
export function currentSchedulePhase(
  schedule: Stripe.SubscriptionSchedule
): Stripe.SubscriptionSchedule.Phase | undefined {
  return (
    schedule.phases.find(
      phase => phase.start_date === schedule.current_phase?.start_date
    ) ?? schedule.phases[0]
  );
}

/**
 * Release a subscription's schedule while it can still change the plan.
 *
 * A pending scheduled downgrade would apply its next phase at period end and
 * undo an immediate upgrade; release the schedule first (the subscription
 * keeps its current state). Found by the billing-lifecycle TLA-ts model.
 */
export async function releasePendingSchedule(
  schedule: ScheduleRef
): Promise<void> {
  if (!schedule) return;
  const scheduleId = typeof schedule === 'string' ? schedule : schedule.id;
  const current = await stripe.subscriptionSchedules.retrieve(scheduleId);
  if (current.status !== 'active' && current.status !== 'not_started') return;
  await stripe.subscriptionSchedules.release(scheduleId);
}

/**
 * Subscription with period fields we need (Stripe SDK types vary by version)
 */
export interface SubscriptionWithPeriod extends Stripe.Subscription {
  current_period_end: number;
  current_period_start: number;
}

/**
 * Since the 2025-03-31 API, billing periods live on subscription items; the
 * pinned 2026-08-26.dahlia API has no top-level period at all. Read the legacy
 * top-level fields first, then the first item, so plan changes still resolve.
 */
export function withSubscriptionPeriod(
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
