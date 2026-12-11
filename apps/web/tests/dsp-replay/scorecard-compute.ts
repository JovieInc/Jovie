/**
 * The scorecard computation: one pass over the observations produces every
 * metric, the strata table, the pillar scores and the composite (spec §9).
 */

import { percentile } from '../../../../scripts/lib/stats.mjs';
import { modelMonthlyCost, PROVIDER_MONTHLY_ALLOWANCE } from './cost-model';
import { evaluateGuardrails } from './scorecard-guardrails';
import { entityMatches, outcomeAcceptable } from './scorecard-matching';
import {
  clamp,
  mean,
  metric,
  metricSpec,
  normalizeMetric,
  ratio,
} from './scorecard-metrics';
import { METRIC_SPECS, PILLAR_WEIGHTS } from './scorecard-spec';
import type {
  CaseObservation,
  MetricValue,
  ObservedEntity,
  PillarScore,
  Scorecard,
  ScorecardOptions,
} from './scorecard-types';

function perStratumA1(
  observations: readonly CaseObservation[]
): Record<string, number | null> {
  const byStratum = new Map<string, CaseObservation[]>();
  for (const observation of observations) {
    const bucket = byStratum.get(observation.stratum) ?? [];
    bucket.push(observation);
    byStratum.set(observation.stratum, bucket);
  }
  const result: Record<string, number | null> = {};
  for (const [stratum, bucket] of byStratum) {
    result[stratum] = precisionOf(bucket);
  }
  return result;
}

/** A1 as specified: of the cases the system returned as resolved, how many
 * carried the labelled entity. Abstention is punished by A6, not here. */
function precisionOf(observations: readonly CaseObservation[]): number | null {
  // A case without an entity label cannot judge precision either way.
  const returned = observations.filter(
    observation =>
      observation.observed.status === 'resolved' &&
      observation.expect.entity !== undefined
  );
  if (returned.length === 0) return null;
  const correct = returned.filter(
    observation =>
      observation.expect.entity !== undefined &&
      entityMatches(observation.expect.entity, observation.observed.entity)
  );
  return ratio(correct.length, returned.length);
}

export function computeScorecard(
  observations: readonly CaseObservation[],
  options: ScorecardOptions = {}
): Scorecard {
  const notes: string[] = [];
  const resolvedLabels = observations.filter(
    observation => observation.expect.status === 'resolved'
  );
  const trapLabels = observations.filter(
    observation => observation.expect.must_not_match.length > 0
  );
  const ambiguousLabels = observations.filter(
    observation => observation.expect.ambiguous === true
  );
  const unambiguousResolvable = observations.filter(
    observation =>
      observation.expect.status === 'resolved' &&
      observation.expect.ambiguous !== true
  );
  const outageCases = observations.filter(
    observation => observation.expect.outage !== undefined
  );

  const a1 = precisionOf(observations);
  const a1PerStratum = perStratumA1(observations);

  let truePositives = 0;
  let returnedLinks = 0;
  let truthLinks = 0;
  for (const observation of observations) {
    if (observation.expect.links_acceptable.length === 0) continue;
    const returned = new Set(observation.observed.links);
    const truth = new Set(observation.expect.links_acceptable);
    for (const provider of returned) {
      returnedLinks += 1;
      if (truth.has(provider)) truePositives += 1;
    }
    truthLinks += truth.size;
  }
  const precision = ratio(truePositives, returnedLinks);
  const recall = ratio(truePositives, truthLinks);
  const a2 =
    precision === null || recall === null || precision + recall === 0
      ? precision === null && recall === null
        ? null
        : 0
      : (2 * precision * recall) / (precision + recall);

  const falsePositives = trapLabels.filter(observation =>
    observation.expect.must_not_match.some(label =>
      entityMatches(label, observation.observed.entity)
    )
  );
  const a3 = ratio(falsePositives.length, trapLabels.length);

  const a4 = ratio(
    ambiguousLabels.filter(
      observation => observation.observed.status === 'ambiguous'
    ).length,
    ambiguousLabels.length
  );
  const a5 = ratio(
    unambiguousResolvable.filter(
      observation => observation.observed.status === 'ambiguous'
    ).length,
    unambiguousResolvable.length
  );
  const a6 = ratio(
    resolvedLabels.filter(observation => observation.observed.links.length > 0)
      .length,
    resolvedLabels.length
  );

  const coverageRatios: number[] = [];
  for (const observation of observations) {
    if (observation.expect.links_acceptable.length === 0) continue;
    const returned = new Set(observation.observed.links);
    const covered = observation.expect.links_acceptable.filter(provider =>
      returned.has(provider)
    ).length;
    coverageRatios.push(covered / observation.expect.links_acceptable.length);
  }
  const a7 = mean(coverageRatios);

  const b1 = a7;

  const completeness: number[] = [];
  for (const observation of observations) {
    // An abstention has no metadata to be complete; it is scored by A4/A6.
    if (observation.observed.status !== 'resolved') continue;
    const entity = observation.observed.entity;
    const required: (keyof ObservedEntity)[] =
      observation.kind === 'album'
        ? ['title', 'artist', 'upc']
        : observation.kind === 'track'
          ? ['title', 'artist', 'isrc']
          : ['title', 'artist'];
    const present = required.filter(field => Boolean(entity[field])).length;
    completeness.push(present / required.length);
  }
  const b2 = mean(completeness);

  const b3 = ratio(
    observations.filter(observation => observation.contractOk).length,
    observations.length
  );

  const degradation = outageCases.map(observation =>
    outcomeAcceptable(
      observation.observed.status,
      observation.expect.outage?.acceptable ?? []
    )
  );
  const b4 = mean(degradation.map(ok => (ok ? 1 : 0)));
  const b5 = mean(
    outageCases.map(observation => (observation.silentFailure ? 1 : 0))
  );

  const latencies = observations.map(observation => observation.latencyMs);
  const c1 =
    options.cliColdStartP95Ms === undefined ? null : options.cliColdStartP95Ms;
  if (c1 === null)
    notes.push('C1 not measured: no built CLI cold-start sample in this run');
  const c2 = percentile(latencies, 95);
  const c3 = percentile(latencies, 50);
  // C4 needs a dependency graph, not a timeline: independent chains finish in
  // the same virtual order as a real chain would, so a timing proxy over-counts.
  const c4 = null;
  notes.push(
    'C4 sequential_depth requires call-graph instrumentation and is reported as a per-case diagnostic only'
  );
  const c5 = percentile(
    observations.map(observation => observation.bytes),
    95
  );

  const perCaseCalls = observations.map(observation => observation.calls);
  const d1 = mean(perCaseCalls);
  const d2 = percentile(perCaseCalls, 95);
  const cacheHits = observations.filter(
    observation => observation.cacheHit
  ).length;
  const d3 = ratio(cacheHits, observations.length);
  if (d3 === 0) {
    notes.push(
      'D3 cache_hit_ratio is 0 because replay revisits each case once; a repeat-heavy workload lands with the caching phase'
    );
  }
  const coalesced = observations.reduce(
    (total, observation) => total + observation.coalescedCalls,
    0
  );
  const d4 = ratio(
    coalesced,
    coalesced + observations.reduce((t, o) => t + o.calls, 0)
  );
  if (d4 === 0) {
    notes.push(
      'D4 coalescing_ratio is 0: no concurrent duplicate requests in a sequential corpus run'
    );
  }
  const d5 = observations.reduce(
    (total, observation) => total + observation.rateLimitViolations,
    0
  );
  const volume = options.targetMonthlyVolume ?? 1_000_000;
  const providerCalls: Record<string, number> = {};
  for (const observation of observations) {
    for (const [provider, count] of Object.entries(
      observation.observed.providers
    )) {
      providerCalls[provider] = (providerCalls[provider] ?? 0) + count;
    }
  }
  const headrooms: number[] = [];
  for (const [provider, count] of Object.entries(providerCalls)) {
    const allowance = PROVIDER_MONTHLY_ALLOWANCE[provider];
    if (!allowance || observations.length === 0) continue;
    const perResolve = count / observations.length;
    if (perResolve <= 0) continue;
    headrooms.push(allowance / (perResolve * volume));
  }
  const d6 = headrooms.length ? Math.min(...headrooms) : null;
  if (d6 === null)
    notes.push(
      'D6 unavailable: no published allowance for the providers this corpus calls'
    );

  const cost = modelMonthlyCost({ resolvesPerMonth: volume });
  const d9 = cost.totalUsd;
  const budgets: Record<string, { calls: number; windowMs: number }> = {
    apple: { calls: 80, windowMs: 60_000 },
    deezer: { calls: 50, windowMs: 5_000 },
    musicbrainz: { calls: 1, windowMs: 1_000 },
    spotify: { calls: 30, windowMs: 1_000 },
  };
  const ceilings: number[] = [];
  for (const [provider, count] of Object.entries(providerCalls)) {
    const budget = budgets[provider];
    if (!budget) continue;
    const perResolve = count / Math.max(1, observations.length);
    if (perResolve <= 0) continue;
    const perSecond = (budget.calls / budget.windowMs) * 1_000;
    ceilings.push((perSecond / perResolve) * 60);
  }
  const slowestCeiling = ceilings.length ? Math.min(...ceilings) : null;

  const metrics: Record<string, MetricValue> = {
    A1: metric(metricSpec('A1'), a1),
    A2: metric(metricSpec('A2'), a2),
    A3: metric(metricSpec('A3'), a3),
    A4: metric(metricSpec('A4'), a4),
    A5: metric(metricSpec('A5'), a5),
    A6: metric(metricSpec('A6'), a6),
    A7: metric(
      metricSpec('A7'),
      a7,
      'mean fraction of ground-truth links returned'
    ),
    B1: metric(metricSpec('B1'), b1),
    B2: metric(
      metricSpec('B2'),
      b2,
      'required fields are contract-bound per entity kind'
    ),
    B3: metric(metricSpec('B3'), b3),
    B4: metric(metricSpec('B4'), b4),
    B5: metric(metricSpec('B5'), b5),
    C1: metric(metricSpec('C1'), c1),
    C2: metric(metricSpec('C2'), c2),
    C3: metric(metricSpec('C3'), c3),
    C4: metric(metricSpec('C4'), c4),
    C5: metric(metricSpec('C5'), c5),
    D1: metric(metricSpec('D1'), d1),
    D2: metric(metricSpec('D2'), d2),
    D3: metric(metricSpec('D3'), d3),
    D4: metric(metricSpec('D4'), d4),
    D5: metric(metricSpec('D5'), d5),
    D6: metric(metricSpec('D6'), d6),
    D7: metric(
      metricSpec('D7'),
      null,
      'not measured in Phase 2A (fake Redis lands with the cache phase)'
    ),
    D8: metric(
      metricSpec('D8'),
      null,
      'not measured in Phase 2A (no database on the replay path)'
    ),
    D9: metric(metricSpec('D9'), d9),
    D10: metric(
      metricSpec('D10'),
      slowestCeiling,
      slowestCeiling === null
        ? undefined
        : `slowest provider sustains ${Math.round(slowestCeiling)} resolves/min (target: the documented 150/min MusicBrainz break-point)`
    ),
  };

  const pillars = {} as Record<'A' | 'B' | 'C' | 'D', PillarScore>;
  for (const pillar of ['A', 'B', 'C', 'D'] as const) {
    const values = METRIC_SPECS.filter(entry => entry.pillar === pillar)
      .map(entry => normalizeMetric(metrics[entry.id] ?? metric(entry, null)))
      .filter((value): value is number => value !== null);
    const total = METRIC_SPECS.filter(entry => entry.pillar === pillar).length;
    pillars[pillar] = {
      score: values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null,
      measuredMetrics: values.length,
      partial: values.length < total,
    };
  }

  const composite =
    pillars.A.score === null ||
    pillars.B.score === null ||
    pillars.C.score === null ||
    pillars.D.score === null
      ? null
      : clamp(
          PILLAR_WEIGHTS.A * pillars.A.score +
            PILLAR_WEIGHTS.B * pillars.B.score +
            PILLAR_WEIGHTS.C * pillars.C.score +
            PILLAR_WEIGHTS.D * pillars.D.score,
          0,
          1.2
        );

  const stratumTable: Record<
    string,
    { cases: number; A1: MetricValue; callsPerResolve: MetricValue }
  > = {};
  const strata = [
    ...new Set(observations.map(observation => observation.stratum)),
  ].sort();
  for (const stratum of strata) {
    const bucket = observations.filter(
      observation => observation.stratum === stratum
    );
    stratumTable[stratum] = {
      cases: bucket.length,
      A1: metric(metricSpec('A1'), a1PerStratum[stratum] ?? null),
      callsPerResolve: metric(
        metricSpec('D1'),
        mean(bucket.map(observation => observation.calls))
      ),
    };
  }

  const guardrails = evaluateGuardrails({
    metrics,
    stratumA1: Object.fromEntries(
      Object.entries(stratumTable).map(([stratum, entry]) => [
        stratum,
        entry.A1.value,
      ])
    ),
    baseline: options.baseline,
  });

  return {
    caseCount: observations.length,
    metrics,
    strata: stratumTable,
    pillars,
    composite,
    guardrails,
    guardrailsTripped: guardrails
      .filter(entry => entry.tripped)
      .map(entry => entry.id),
    notes,
  };
}
