/**
 * Named factory metrics seeded into the ratchet registry (CAMT-90).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shrinkOnlyCeiling } from './factory-cost-ratchets.mjs';
import {
  AGENTS_MAP_PATH,
  DESIGN_SYSTEM_COMPILE_PATH,
  DOC_FRESHNESS_PATH,
  HARNESS_LOCK_IN_ID,
  HARNESS_LOCK_IN_PATH,
  NAMED_METRICS_PATH,
  SHIPPING_SLO_BASELINE_PATH,
  SHIPPING_SLO_LATEST_PATH,
} from './factory-ratchet-paths.mjs';

function readJson(repoRoot, path) {
  return JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
}

export function namedMetricSeeds(repoRoot, nowIso, registry = null) {
  const slo = existsSync(join(repoRoot, SHIPPING_SLO_LATEST_PATH))
    ? readJson(repoRoot, SHIPPING_SLO_LATEST_PATH)
    : {};
  const baseline = existsSync(join(repoRoot, SHIPPING_SLO_BASELINE_PATH))
    ? readJson(repoRoot, SHIPPING_SLO_BASELINE_PATH)
    : {};
  const named = existsSync(join(repoRoot, NAMED_METRICS_PATH))
    ? readJson(repoRoot, NAMED_METRICS_PATH)
    : {};
  const compile = existsSync(join(repoRoot, DESIGN_SYSTEM_COMPILE_PATH))
    ? readJson(repoRoot, DESIGN_SYSTEM_COMPILE_PATH)
    : {};
  const freshness = existsSync(join(repoRoot, DOC_FRESHNESS_PATH))
    ? readJson(repoRoot, DOC_FRESHNESS_PATH)
    : {};
  const agentsText = existsSync(join(repoRoot, AGENTS_MAP_PATH))
    ? readFileSync(join(repoRoot, AGENTS_MAP_PATH), 'utf8')
    : '';
  const agentsLines = agentsText === '' ? 0 : agentsText.split('\n').length;
  const mergesPerDay = slo?.throughput?.mergesPerDay ?? null;
  const sloAt = slo?.at ?? nowIso;
  const namedAt = named?.at ?? nowIso;
  return [
    {
      id: 'merges-per-hour-24h',
      name: 'merges/hr (24h)',
      measures: 'PRs merged to main per hour, trailing 24h',
      direction: 'higher',
      current: named?.mergesPerHour24h ?? null,
      target: named?.mergesPerHour24hTarget ?? 3.5,
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
    },
    {
      id: 'merges-per-hour-7d',
      name: 'merges/hr (7d)',
      measures: 'PRs merged to main per hour, trailing 7d',
      direction: 'higher',
      current:
        named?.mergesPerHour7d ??
        (typeof mergesPerDay === 'number'
          ? Number((mergesPerDay / 24).toFixed(3))
          : null),
      target:
        (baseline?.metrics?.['throughput.merges_per_day']?.value ?? 20) / 24,
      owner: 'scripts/lib/shipping-slo.mjs#throughputTrend',
      source:
        named?.mergesPerHour7d != null
          ? NAMED_METRICS_PATH
          : `${SHIPPING_SLO_LATEST_PATH}#throughput.mergesPerDay`,
      lastUpdated: named?.mergesPerHour7d != null ? namedAt : sloAt,
      slaMinutes: named?.mergesPerHour7d != null ? 10080 : 2160,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource:
        named?.mergesPerHour7d != null
          ? NAMED_METRICS_PATH
          : SHIPPING_SLO_LATEST_PATH,
      freshnessField: 'at',
    },
    {
      id: 'clean-merges-per-hour-24h',
      name: 'clean merges/hr (24h)',
      measures:
        'Verified-clean merges per hour; unverified counts as not clean',
      direction: 'higher',
      current: named?.cleanMergesPerHour24h ?? null,
      target: 'optimize merges/hr without letting clean rate fall',
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
    },
    {
      id: 'required-gate-decided-red-24h',
      name: 'required-gate decided-red (24h)',
      measures:
        'Required-gate decided-red, cancels excluded. Advisory Storybook is not a required-gate failure.',
      direction: 'lower',
      current: named?.requiredGateDecidedRed24h ?? null,
      target: named?.requiredGateDecidedRedTarget ?? 0.1,
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
    },
    {
      id: 'required-gate-decided-red-7d',
      name: 'required-gate decided-red (7d)',
      measures:
        'Required-gate decided-red, cancels excluded. Advisory Storybook is not a required-gate failure.',
      direction: 'lower',
      current: named?.requiredGateDecidedRed7d ?? null,
      target: named?.requiredGateDecidedRedTarget ?? 0.1,
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
    },
    {
      id: 'mq-failure-rate',
      name: 'MQ failure rate',
      measures: 'Merge-queue ejection rate, 7d',
      direction: 'lower',
      current: slo?.queueEjectionRate ?? null,
      target: baseline?.metrics?.['merge_queue.ejection_rate']?.value ?? 0.1,
      owner: 'shipping SLO',
      source: `${SHIPPING_SLO_LATEST_PATH}#queueEjectionRate`,
      lastUpdated: sloAt,
      slaMinutes: 2160,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: SHIPPING_SLO_LATEST_PATH,
      freshnessField: 'at',
    },
    {
      id: 'pr-check-time',
      name: 'PR check time',
      measures: 'Required CI gate p95',
      direction: 'lower',
      current: {
        pullRequestSeconds: slo?.ciP95Seconds?.pull_request ?? null,
        mergeGroupSeconds: slo?.ciP95Seconds?.merge_group ?? null,
        measurementGap: slo?.ciP95Seconds?.pull_request == null,
      },
      target: {
        pullRequestSeconds:
          baseline?.metrics?.['ci_walltime.pull_request.p95']?.value ?? 900,
        mergeGroupSeconds:
          baseline?.metrics?.['ci_walltime.merge_group.p95']?.value ?? 1200,
      },
      owner: 'scripts/lib/ci-duration-ratchet.mjs',
      source: `${SHIPPING_SLO_LATEST_PATH}#ciP95Seconds`,
      lastUpdated: sloAt,
      slaMinutes: 2160,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: SHIPPING_SLO_LATEST_PATH,
      freshnessField: 'at',
    },
    {
      id: 'design-system-baseline',
      name: 'design-system baseline',
      measures: 'Shrink-only design-system compile offenders',
      direction: 'lower',
      current: compile?.count ?? null,
      target: 0,
      owner: 'scripts/design-system-compile-ratchet.mjs',
      source: DESIGN_SYSTEM_COMPILE_PATH,
      lastUpdated: nowIso,
      slaMinutes: 129600,
      kind: 'named-metric',
      freshness: 'lockfile',
    },
    {
      id: 'agents-md-budget',
      name: 'AGENTS.md budget',
      measures: 'Root agent map length',
      direction: 'lower',
      current: agentsLines,
      target: freshness?.agentsMap?.maxLines ?? 120,
      owner: 'scripts/lib/doc-freshness.mjs',
      source: `${DOC_FRESHNESS_PATH}#agentsMap.maxLines`,
      lastUpdated: nowIso,
      slaMinutes: 129600,
      kind: 'named-metric',
      freshness: 'lockfile',
    },
    {
      id: 'escalation-count',
      name: 'escalation count',
      measures: 'Factory escalations that reached Tim',
      direction: 'lower',
      current: named?.escalationCount ?? null,
      target: 0,
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
      measurementGap: named?.escalationCount == null,
    },
    {
      id: 'warn-only-inventory',
      name: 'warn-only inventory',
      measures: 'Warn-only / advisory checks still in the factory',
      direction: 'lower',
      current: named?.warnOnlyInventory ?? null,
      target: 'convert except Lighthouse on main',
      owner: 'jovie-ci',
      source: NAMED_METRICS_PATH,
      lastUpdated: namedAt,
      slaMinutes: 10080,
      kind: 'named-metric',
      freshness: 'live',
      freshnessSource: NAMED_METRICS_PATH,
      freshnessField: 'at',
    },
    harnessLockInSeed(repoRoot, nowIso, registry),
  ];
}

export function harnessLockInSeed(repoRoot, nowIso, registry = null) {
  const snap = existsSync(join(repoRoot, HARNESS_LOCK_IN_PATH))
    ? readJson(repoRoot, HARNESS_LOCK_IN_PATH)
    : {};
  const current = Array.isArray(snap?.rows)
    ? snap.rows.length
    : (snap?.current ?? null);
  const priorCeiling = registry?.entries?.find(
    entry => entry.id === HARNESS_LOCK_IN_ID
  )?.lockedCeiling;
  let accepted = snap?.lockedCeiling;
  if (typeof priorCeiling === 'number') {
    accepted =
      typeof accepted === 'number'
        ? Math.min(accepted, priorCeiling)
        : priorCeiling;
  }
  return {
    id: HARNESS_LOCK_IN_ID,
    name: 'harness lock-in rows',
    measures:
      'Harness lock-in list rows that block a one-hour config-only swap',
    direction: 'lower',
    current,
    target: snap?.target ?? 0,
    owner: 'jovie-ci',
    source: HARNESS_LOCK_IN_PATH,
    lastUpdated: snap?.at ?? nowIso,
    slaMinutes: 10080,
    kind: 'named-metric',
    freshness: 'live',
    freshnessSource: HARNESS_LOCK_IN_PATH,
    freshnessField: 'at',
    lockedCeiling: shrinkOnlyCeiling(accepted, current),
  };
}

export function checkHarnessLockIn(repoRoot, registry) {
  const errors = [];
  const entry = (registry?.entries ?? []).find(
    item => item.id === HARNESS_LOCK_IN_ID
  );
  if (!entry) return [`quality metric ${HARNESS_LOCK_IN_ID} is not registered`];
  if (!existsSync(join(repoRoot, HARNESS_LOCK_IN_PATH)))
    return [`missing ${HARNESS_LOCK_IN_PATH}`];
  const snap = readJson(repoRoot, HARNESS_LOCK_IN_PATH);
  const rows = Array.isArray(snap?.rows) ? snap.rows : [];
  if (rows.length !== entry.current)
    errors.push(
      `${HARNESS_LOCK_IN_ID}: current ${entry.current} does not match ${rows.length} rows`
    );
  if (entry.direction !== 'lower')
    errors.push(`${HARNESS_LOCK_IN_ID}: direction must be lower`);
  if (entry.lockRule !== 'shrink-only')
    errors.push(`${HARNESS_LOCK_IN_ID}: lockRule must be shrink-only`);
  const ceiling = entry.lockedCeiling ?? snap?.lockedCeiling;
  if (typeof ceiling === 'number' && entry.current > ceiling)
    errors.push(
      `${HARNESS_LOCK_IN_ID}: current ${entry.current} exceeds shrink-only ceiling ${ceiling}`
    );
  return errors;
}
