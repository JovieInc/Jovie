/**
 * Scorecard shapes (harness spec §9).
 *
 * The types are split from their computation so a report, a test and the eval
 * script can agree on one vocabulary without importing the math.
 */

import type { CorpusCaseDoc } from './corpus';

export type ObservedStatus =
  | 'resolved'
  | 'ambiguous'
  | 'no_match'
  | 'invalid_input'
  | 'upstream_error'
  | 'contract_violation';

export interface ObservedEntity {
  readonly title: string | null;
  readonly artist: string | null;
  readonly isrc: string | null;
  readonly upc: string | null;
}

export interface CaseObservation {
  readonly id: string;
  readonly stratum: string;
  readonly release: string;
  readonly kind: 'artist' | 'track' | 'album';
  readonly expect: CorpusCaseDoc['expect'];
  readonly observed: {
    readonly status: ObservedStatus;
    readonly entity: ObservedEntity;
    readonly links: readonly string[];
    readonly providers: Readonly<Record<string, number>>;
  };
  readonly contractOk: boolean;
  readonly calls: number;
  readonly latencyMs: number;
  readonly depth: number;
  readonly bytes: number;
  readonly silentFailure: boolean;
  readonly cacheHit: boolean;
  readonly budgetWaitMs: number;
  readonly coalescedCalls: number;
  readonly rateLimitViolations: number;
}

export type MetricDirection = 'higher' | 'lower';

export interface MetricValue {
  readonly value: number | null;
  readonly target: number;
  readonly direction: MetricDirection;
  readonly measured: boolean;
  readonly note?: string;
}

export interface MetricSpec {
  readonly id: string;
  readonly pillar: 'A' | 'B' | 'C' | 'D';
  readonly label: string;
  readonly target: number;
  readonly direction: MetricDirection;
}

export interface ScorecardOptions {
  /** Wall-clock CLI cold start, measured outside replay (C1). */
  readonly cliColdStartP95Ms?: number;
  /** Target monthly volume for D6/D9. */
  readonly targetMonthlyVolume?: number;
  readonly baseline?: Scorecard;
}

export interface PillarScore {
  readonly score: number | null;
  readonly measuredMetrics: number;
  readonly partial: boolean;
}

export interface GuardrailResult {
  readonly id: string;
  readonly condition: string;
  readonly tripped: boolean;
  readonly detail: string;
}

export interface Scorecard {
  readonly caseCount: number;
  readonly metrics: Readonly<Record<string, MetricValue>>;
  readonly strata: Readonly<
    Record<
      string,
      {
        readonly cases: number;
        readonly A1: MetricValue;
        readonly callsPerResolve: MetricValue;
      }
    >
  >;
  readonly pillars: Readonly<Record<'A' | 'B' | 'C' | 'D', PillarScore>>;
  readonly composite: number | null;
  readonly guardrails: readonly GuardrailResult[];
  readonly guardrailsTripped: readonly string[];
  readonly notes: readonly string[];
}
