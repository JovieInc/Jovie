import { probabilityAtLeast } from './posterior';

export interface FunnelDay {
  /** UTC day number since 1970-01-01. Rates use fully observed cohorts. */
  day: number;
  goldenPathGreen: boolean;
  signupToActivatedIn7d: { signups: number; activated: number };
  activatedToPaidIn30d: { activated: number; paid: number };
  /** Best free loop's estimated loaded payback, or null without evidence. */
  bestFreePaybackMonths: number | null;
  openSignupDeadManAlert: boolean;
  openSignupDriftAlert: boolean;
}

export interface FunnelState {
  asOfDay: number;
  days: readonly FunnelDay[];
}

export function funnelBar(state: FunnelState) {
  const recent = state.days
    .filter(day => day.day <= state.asOfDay && day.day > state.asOfDay - 14)
    .sort((a, b) => a.day - b.day);

  const passed =
    recent.length === 14 &&
    recent.every((day, index) => {
      const { signups, activated } = day.signupToActivatedIn7d;
      const paidCohort = day.activatedToPaidIn30d;
      return (
        day.day === state.asOfDay - 13 + index &&
        day.goldenPathGreen &&
        !day.openSignupDeadManAlert &&
        !day.openSignupDriftAlert &&
        day.bestFreePaybackMonths !== null &&
        day.bestFreePaybackMonths >= 0 &&
        day.bestFreePaybackMonths < 3 &&
        paidCohort.paid >= 20 &&
        probabilityAtLeast(activated, signups, 0.3) >= 0.8 &&
        probabilityAtLeast(paidCohort.paid, paidCohort.activated, 0.1) >= 0.8
      );
    });

  return { passed };
}
