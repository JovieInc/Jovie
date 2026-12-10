/**
 * The six hard guardrails and the baseline-relative stratum check (spec §9.3).
 * A tripped guardrail invalidates the composite; it never lowers it.
 */

import type {
  GuardrailResult,
  MetricValue,
  Scorecard,
} from './scorecard-types';

const GUARDRAIL_THRESHOLDS = {
  A3: 0.01,
  B5: 0,
  B3: 1,
  D5: 0,
  A6: 0.85,
  stratumDropPoints: 3,
} as const;

export function evaluateGuardrails(input: {
  readonly metrics: Readonly<Record<string, MetricValue>>;
  readonly stratumA1?: Readonly<Record<string, number | null>>;
  readonly baseline?: Scorecard;
}): readonly GuardrailResult[] {
  const value = (id: string): number | null => input.metrics[id]?.value ?? null;
  const a3 = value('A3');
  const b5 = value('B5');
  const b3 = value('B3');
  const d5 = value('D5');
  const a6 = value('A6');

  const results: GuardrailResult[] = [
    {
      id: 'A3',
      condition: 'false_positive_rate > 0.01',
      tripped: a3 !== null && a3 > GUARDRAIL_THRESHOLDS.A3,
      detail: a3 === null ? 'not measured' : a3.toFixed(4),
    },
    {
      id: 'B5',
      condition: 'silent_failure_rate > 0',
      tripped: b5 !== null && b5 > GUARDRAIL_THRESHOLDS.B5,
      detail: b5 === null ? 'not measured' : b5.toFixed(4),
    },
    {
      id: 'B3',
      condition: 'contract_pass_rate < 1.0',
      tripped: b3 !== null && b3 < GUARDRAIL_THRESHOLDS.B3,
      detail: b3 === null ? 'not measured' : b3.toFixed(4),
    },
    {
      id: 'D5',
      condition: 'rate_limit_violations > 0',
      tripped: d5 !== null && d5 > GUARDRAIL_THRESHOLDS.D5,
      detail: d5 === null ? 'not measured' : String(d5),
    },
    {
      id: 'A6',
      condition: 'coverage_recall < 0.85',
      tripped: a6 !== null && a6 < GUARDRAIL_THRESHOLDS.A6,
      detail: a6 === null ? 'not measured' : a6.toFixed(4),
    },
  ];

  if (input.stratumA1 && input.baseline) {
    for (const [stratum, current] of Object.entries(input.stratumA1)) {
      const previous = input.baseline.strata[stratum]?.A1.value ?? null;
      if (current === null || previous === null) continue;
      const dropPoints = (previous - current) * 100;
      results.push({
        id: `stratum:${stratum}`,
        condition: 'stratum A1 drops > 3 points vs baseline',
        tripped: dropPoints > GUARDRAIL_THRESHOLDS.stratumDropPoints,
        detail: `${previous.toFixed(3)} -> ${current.toFixed(3)} (${dropPoints.toFixed(1)} pts)`,
      });
    }
  }

  return results;
}
