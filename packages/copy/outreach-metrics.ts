import type { OutreachGateResult } from './outreach-gate.ts';
import { OUTREACH_POLICY } from './outreach-lint.ts';

/** Sprint scoreboard: simulated-yes pass rate on the first draft and after rewrites. */
export function summarizeSimulatedYes(results: readonly OutreachGateResult[]): {
  readonly drafts: number;
  readonly firstDraftPassRate: number | null;
  readonly finalPassRate: number | null;
  readonly dropped: number;
  readonly blocked: number;
} {
  const judged = results.filter(result => result.status !== 'blocked');
  const rate = (count: number) =>
    judged.length ? count / judged.length : null;
  return {
    drafts: judged.length,
    firstDraftPassRate: rate(
      judged.filter(result => result.firstDraftPass).length
    ),
    finalPassRate: rate(
      judged.filter(result => result.status === 'pass').length
    ),
    dropped: judged.filter(result => result.status === 'drop').length,
    blocked: results.length - judged.length,
  };
}

/** One sent message: what the simulator predicted and what the person did. */
export interface OutreachOutcome {
  readonly simulatedYesRate: number;
  readonly positiveReply: boolean;
}

/** Mean squared error of simulated yes against real positive replies; null with no sends. */
export function outreachBrierScore(
  outcomes: readonly OutreachOutcome[]
): number | null {
  if (!outcomes.length) return null;
  return (
    outcomes.reduce(
      (total, outcome) =>
        total +
        (outcome.simulatedYesRate - (outcome.positiveReply ? 1 : 0)) ** 2,
      0
    ) / outcomes.length
  );
}

/** Sends needed before calibration may move the bar. */
export const CALIBRATION_MIN_SENDS = 20;
/** Predicted minus real positive-reply rate above which the simulator is too generous. */
export const CALIBRATION_GENEROSITY_MARGIN = 0.15;

/**
 * Calibration after real sends. When the simulator predicts yes well above the
 * real positive reply rate, the bar rises by one yes. It never loosens.
 */
export function calibratePassYes(
  outcomes: readonly OutreachOutcome[],
  passYes: number = OUTREACH_POLICY.passYes
): {
  readonly passYes: number;
  readonly tightened: boolean;
  readonly sends: number;
  readonly brier: number | null;
  readonly positiveReplyRate: number | null;
  readonly generosity: number | null;
} {
  const sends = outcomes.length;
  const brier = outreachBrierScore(outcomes);
  if (!sends)
    return {
      passYes,
      tightened: false,
      sends,
      brier,
      positiveReplyRate: null,
      generosity: null,
    };
  const positiveReplyRate =
    outcomes.filter(outcome => outcome.positiveReply).length / sends;
  const predicted =
    outcomes.reduce((total, outcome) => total + outcome.simulatedYesRate, 0) /
    sends;
  const generosity = predicted - positiveReplyRate;
  const tightened =
    sends >= CALIBRATION_MIN_SENDS &&
    generosity > CALIBRATION_GENEROSITY_MARGIN &&
    passYes < OUTREACH_POLICY.samples;
  return {
    passYes: tightened ? passYes + 1 : passYes,
    tightened,
    sends,
    brier,
    positiveReplyRate,
    generosity,
  };
}
