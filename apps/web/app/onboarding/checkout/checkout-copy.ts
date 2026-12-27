import { computeRatePercent } from '@/lib/analytics/metrics';

/**
 * What the paid plan turns on today, one short line each (JOV-17982). Each is
 * entitlement-gated and subject to review where required.
 */
export const UPGRADE_OFFER_LINES = [
  'Countdown pages before every release',
  "A verified badge, once our team checks it's you",
] as const;

/** One line for an artist who already has the plan. */
export const UPGRADE_ACTIVE_SUMMARY =
  'Countdown pages and full numbers are on.';

/** The checkout button, with the price it will charge. */
export function checkoutStartLabel(price: string): string {
  return `Start for ${price}`;
}

export function addedTaxTerms(
  price: string,
  interval: 'month' | 'year'
): string {
  const cadence = interval === 'month' ? 'monthly' : 'yearly';
  return `${price} ${cadence} plus any sales tax, until you cancel.`;
}

export function getAnnualSavingsPercent(
  monthlyAmount: number,
  annualAmount: number
): number {
  const yearlyAtMonthly = monthlyAmount * 12;
  return computeRatePercent(yearlyAtMonthly - annualAmount, yearlyAtMonthly, 0);
}
