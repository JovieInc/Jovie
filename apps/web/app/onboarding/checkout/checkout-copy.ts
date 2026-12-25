import { computeRatePercent } from '@/lib/analytics/metrics';
import { getLimit } from '@/lib/entitlements/registry';

const PRO_ANALYTICS_DAYS = getLimit('pro', 'analyticsRetentionDays');

/**
 * What the paid plan turns on today, one short line each (JOV-17982). Each is
 * entitlement-gated: pre-release countdown pages, the paid analytics window
 * with city breakdowns, and a verification request our team reviews.
 */
export const UPGRADE_OFFER_LINES = [
  'Countdown pages before every release',
  `${PRO_ANALYTICS_DAYS} days of numbers, down to the city`,
  "A verified badge, once our team checks it's you",
] as const;

/** One line for an artist who already has the plan. */
export const UPGRADE_ACTIVE_SUMMARY =
  'Countdown pages and full numbers are on.';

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
