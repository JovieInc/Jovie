/**
 * Deterministic scorecard (harness spec §9).
 *
 * Four pillars, each a set of primary scalars with a target, plus six hard
 * guardrails that invalidate the composite outright. Every metric is computed
 * per stratum and macro-averaged, so a gain in an easy stratum cannot hide a
 * loss in a hard one.
 *
 * A metric with no measurable input is reported as `measured: false` and
 * excluded from its pillar mean. It is never filled with a fabricated value:
 * a scorecard that invents inputs is worse than one that admits a gap.
 *
 * This module is the public surface; the vocabulary, the catalogue, the math,
 * the matching rules, the computation, the guardrails and the Markdown live
 * beside it in `scorecard-*.ts`.
 */

export * from './scorecard-compute';
export * from './scorecard-guardrails';
export * from './scorecard-markdown';
export * from './scorecard-matching';
export * from './scorecard-metrics';
export * from './scorecard-spec';
export * from './scorecard-types';
