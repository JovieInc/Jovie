/**
 * Scoreboard trust contract (JOV-16952, JOV-8705, JOV-16988).
 *
 * Scoreboard rule:
 * - `red` means a trustworthy (fresh, complete, sufficiently sampled) check failed
 *   and may reprioritize the team.
 * - `missing` / partial (`measurement_gap`) or `stale` means fix the measurement
 *   before letting it reprioritize the team.
 * - `insufficient_sample` means the measurement is healthy, but too few verified
 *   units exist in the window to evaluate a rate or regression.
 *
 * Pure and I/O-free so Shipping SLO, Summer pickup share, and cost receipts
 * enforce the exact same decision semantics.
 */

export const SCOREBOARD_SCHEMA = 'jovie-scoreboard-status/v1';
export const DEFAULT_SCOREBOARD_STALE_AFTER_MS = 36 * 3_600_000;

export const SCOREBOARD_STATUSES = Object.freeze([
  'green',
  'red',
  'measurement_gap',
  'stale',
  'insufficient_sample',
]);

/**
 * Evaluate freshness of an ISO timestamp or epoch ms against `nowMs`.
 * Invalid or future timestamps are treated as missing (not fresh).
 */
export function evaluateFreshness(
  observedAt,
  { nowMs = Date.now(), staleAfterMs = DEFAULT_SCOREBOARD_STALE_AFTER_MS } = {}
) {
  if (observedAt == null) {
    return { fresh: false, stale: false, missing: true, ageMs: null };
  }
  const atMs =
    typeof observedAt === 'number'
      ? observedAt
      : Date.parse(String(observedAt));
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs) || atMs > nowMs) {
    return { fresh: false, stale: false, missing: true, ageMs: null };
  }
  const ageMs = nowMs - atMs;
  const stale = ageMs > staleAfterMs;
  return { fresh: !stale, stale, missing: false, ageMs };
}

/**
 * Classify a single scoreboard check under the Scoreboard Rule.
 *
 * Invariants:
 * 1. `status === 'red'` is ONLY reachable when `fresh && complete && sampleCount >= minSamples && passed === false`.
 * 2. `reprioritizeTeam === true` ONLY when `status === 'red'`.
 * 3. Missing, partial, or stale inputs always produce `reprioritizeTeam: false`
 *    and `action: 'fix_measurement'`.
 *
 * @param {{
 *   key: string,
 *   fresh: boolean,
 *   stale?: boolean,
 *   complete: boolean,
 *   sampleCount?: number | null,
 *   minSamples?: number,
 *   passed?: boolean | null,
 *   reasons?: string[],
 * }} input
 */
export function evaluateScoreboardCheck({
  key,
  fresh,
  stale = false,
  complete,
  sampleCount = null,
  minSamples = 1,
  passed = null,
  reasons = [],
}) {
  const cleanReasons = [...new Set((reasons ?? []).filter(Boolean))];
  if (!complete) {
    return {
      key,
      status: 'measurement_gap',
      trustworthy: false,
      reprioritizeTeam: false,
      action: 'fix_measurement',
      reasons: cleanReasons.length ? cleanReasons : ['measurement incomplete'],
    };
  }
  if (!fresh) {
    return {
      key,
      status: stale ? 'stale' : 'measurement_gap',
      trustworthy: false,
      reprioritizeTeam: false,
      action: 'fix_measurement',
      reasons: cleanReasons.length
        ? cleanReasons
        : [stale ? 'measurement stale' : 'observation timestamp missing'],
    };
  }
  const count = Number.isFinite(sampleCount) ? Number(sampleCount) : 0;
  if (count < minSamples) {
    return {
      key,
      status: 'insufficient_sample',
      trustworthy: true,
      reprioritizeTeam: false,
      action: 'wait_for_sample',
      reasons: cleanReasons.length
        ? cleanReasons
        : [`sample count ${count} below minimum ${minSamples}`],
    };
  }
  if (passed === false) {
    return {
      key,
      status: 'red',
      trustworthy: true,
      reprioritizeTeam: true,
      action: 'reprioritize',
      reasons: cleanReasons.length
        ? cleanReasons
        : ['trustworthy check failed'],
    };
  }
  if (passed !== true) {
    return {
      key,
      status: 'measurement_gap',
      trustworthy: false,
      reprioritizeTeam: false,
      action: 'fix_measurement',
      reasons: cleanReasons.length ? cleanReasons : ['verdict missing'],
    };
  }
  return {
    key,
    status: 'green',
    trustworthy: true,
    reprioritizeTeam: false,
    action: 'none',
    reasons: [],
  };
}

/**
 * Roll up multiple scoreboard checks without letting measurement gaps or
 * staleness masquerade as a trustworthy red check.
 */
export function summarizeScoreboard(checks) {
  const list = (checks ?? []).filter(Boolean);
  const byStatus = status =>
    list.filter(c => c.status === status).map(c => c.key);
  const redChecks = byStatus('red');
  const measurementGapChecks = byStatus('measurement_gap');
  const staleChecks = byStatus('stale');
  const insufficientSampleChecks = byStatus('insufficient_sample');

  let overallStatus = 'green';
  if (redChecks.length > 0) overallStatus = 'red';
  else if (measurementGapChecks.length > 0) overallStatus = 'measurement_gap';
  else if (staleChecks.length > 0) overallStatus = 'stale';
  else if (insufficientSampleChecks.length > 0)
    overallStatus = 'insufficient_sample';

  return {
    schema: SCOREBOARD_SCHEMA,
    overallStatus,
    reprioritizeTeam: redChecks.length > 0,
    fixMeasurementFirst:
      measurementGapChecks.length > 0 || staleChecks.length > 0,
    redChecks,
    measurementGapChecks,
    staleChecks,
    insufficientSampleChecks,
    checks: list,
  };
}

/**
 * Assemble the Shipping SLO scoreboard rollup so consumers never confuse a
 * missing or stale metric with a trustworthy red regression.
 */
export function buildShippingSloScoreboard({
  evaluation,
  summerPickupShare,
  ciGateTiming,
}) {
  const checks = [];
  const regressions = evaluation?.regressions ?? [];
  checks.push(
    evaluateScoreboardCheck({
      key: 'shipping_slo_regressions',
      fresh: true,
      complete: true,
      sampleCount: 1,
      minSamples: 1,
      passed: regressions.length === 0,
      reasons: regressions.map(r => r.key),
    })
  );
  if (summerPickupShare?.scoreboard) {
    checks.push(summerPickupShare.scoreboard);
  }
  for (const [cohort, row] of Object.entries(ciGateTiming?.cohorts ?? {})) {
    const cov = row?.coverage;
    if (!cov) continue;
    checks.push(
      evaluateScoreboardCheck({
        key: `ci_gate.${cohort}`,
        fresh: cov !== 'stale',
        stale: cov === 'stale',
        complete: cov === 'ready' || cov === 'insufficient',
        sampleCount: row?.n ?? 0,
        minSamples: cov === 'insufficient' ? (row?.n ?? 0) + 1 : 1,
        passed: !regressions.some(r => r.key === `ci_walltime.${cohort}.p95`),
        reasons: cov === 'ready' ? [] : [`ci_gate.${cohort} coverage=${cov}`],
      })
    );
  }
  return summarizeScoreboard(checks);
}
