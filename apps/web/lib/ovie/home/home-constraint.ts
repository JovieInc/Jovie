/**
 * Tiny Home presentation helper kept free of company-blocker / company-state
 * so OvieHomeCanvas does not pull the revenue-blocker builder into admin
 * first-load JS.
 */

import type { HomeLoopConstraint } from '@/lib/home-loop/contract';

/** The slice of a company blocker Home's constraint adapter needs. */
export interface HomeRevenueConstraint {
  readonly tone: 'bad' | 'warn';
  readonly text: string;
  readonly detailsHref: string;
}

/** Home shows the revenue blocker; shipping health only when none is known. */
export function homeConstraint(
  revenue: HomeRevenueConstraint | null,
  shipping: HomeLoopConstraint | null
): HomeLoopConstraint | null {
  if (!revenue) return shipping;
  return {
    tone: revenue.tone,
    text: revenue.text,
    detailsHref: revenue.detailsHref,
  };
}
