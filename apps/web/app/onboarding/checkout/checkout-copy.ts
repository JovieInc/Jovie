import { computeRatePercent } from '@/lib/analytics/metrics';
import {
  ANALYTICS_RANGE_DAYS,
  clampRangeToRetention,
} from '@/lib/analytics/time-range';
import { getEntitlements } from '@/lib/entitlements/registry';

const free = getEntitlements('free').limits;
const pro = getEntitlements('pro').limits;

// A plan can retain more history than the dashboard can display (JOV-18161).
function historyDays(retention: number | null) {
  return ANALYTICS_RANGE_DAYS[
    clampRangeToRetention('all', retention ?? Infinity)
  ];
}

/**
 * What the paid plan turns on today, one short line each (JOV-17982). Each is
 * entitlement-gated and subject to review where required.
 */
export const UPGRADE_OFFER_LINES = [
  `${historyDays(pro.analyticsRetentionDays)} days of numbers, not ${historyDays(free.analyticsRetentionDays)}`,
  `${pro.aiWeeklyMessageLimit} messages to Jovie a week, not ${free.aiWeeklyMessageLimit}`,
  "A verified badge, once we confirm it's you",
] as const;

/** One line for an artist who already has the plan. */
export const UPGRADE_ACTIVE_SUMMARY =
  'You have more messages and a longer history for your numbers.';

/** The checkout button, with the price it will charge. */
export function checkoutStartLabel(price: string): string {
  return `Start for ${price}`;
}

export function getAnnualSavingsPercent(
  monthlyAmount: number,
  annualAmount: number
): number {
  const yearlyAtMonthly = monthlyAmount * 12;
  return computeRatePercent(yearlyAtMonthly - annualAmount, yearlyAtMonthly, 0);
}
