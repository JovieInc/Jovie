/** Cost ratchets (CAMT-90). */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const COST_METRICS_PATH = 'docs/metrics/factory-cost-metrics.json';
/** Vendor spend snapshots: JovieInc/Ops `jovie-private/` (captain=Fleet). */
export const COST_METRICS_PRIVATE_REL =
  'metrics/factory-cost-metrics.snapshot.json';

const VENDOR_SPEND_PUBLIC_KEY_RE =
  /\b(?:billedUsd|spentUsd|cutTargetUsd|last7DailyUsd|cdnObservabilityUsd|cdnObservabilityUsdLast7|prodCdnRequestsLast7|summerBlobOpsLast7)\b/;
export const COST_METRIC_IDS = Object.freeze([
  'cost-vercel-team',
  'cost-neon-org',
  'cost-ci-minutes',
  'cost-model-api',
  'cost-prod-cdn-requests',
  'cost-summer-blob-ops',
  'cost-cdn-observability-usd',
]);

const DAY_MS = 86_400_000;

function readJson(repoRoot, path) {
  return JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
}

export function resolvePrivateCostMetricsDir() {
  return (
    process.env.JOVIE_PRIVATE_DIR || join(homedir(), 'Ops', 'jovie-private')
  );
}

export function resolvePrivateCostMetricsPath() {
  return join(resolvePrivateCostMetricsDir(), COST_METRICS_PRIVATE_REL);
}

function mergeObjects(base = {}, overlay = {}) {
  return { ...base, ...overlay };
}

/** Public schema and unit-free ratios; vendor snapshots from private Ops checkout. */
export function loadCostMetricsSnapshot(repoRoot) {
  const pub = existsSync(join(repoRoot, COST_METRICS_PATH))
    ? readJson(repoRoot, COST_METRICS_PATH)
    : {};
  const privPath = resolvePrivateCostMetricsPath();
  let priv = {};
  if (existsSync(privPath)) {
    try {
      priv = JSON.parse(readFileSync(privPath, 'utf8'));
    } catch {
      priv = {};
    }
  }
  return {
    ...pub,
    ...priv,
    vercel: mergeObjects(pub.vercel, priv.vercel),
    neon: mergeObjects(pub.neon, priv.neon),
    ciMinutes: mergeObjects(pub.ciMinutes, priv.ciMinutes),
    modelApi: mergeObjects(pub.modelApi, priv.modelApi),
    dailyLockedCeilings: mergeObjects(
      pub.dailyLockedCeilings,
      priv.dailyLockedCeilings
    ),
    ratios: mergeObjects(pub.ratios, priv.ratios),
    at: priv.at ?? pub.at,
    prodCdnRequests: priv.prodCdnRequests ?? pub.prodCdnRequests ?? null,
    prodCdnRequestsLast7:
      priv.prodCdnRequestsLast7 ?? pub.prodCdnRequestsLast7 ?? null,
    summerBlobOps: priv.summerBlobOps ?? pub.summerBlobOps ?? null,
    summerBlobOpsLast7:
      priv.summerBlobOpsLast7 ?? pub.summerBlobOpsLast7 ?? null,
    cdnObservabilityUsd:
      priv.cdnObservabilityUsd ?? pub.cdnObservabilityUsd ?? null,
    cdnObservabilityUsdLast7:
      priv.cdnObservabilityUsdLast7 ?? pub.cdnObservabilityUsdLast7 ?? null,
  };
}

/** Fail when vendor spend snapshots are still committed in the public tree. */
export function costRegistryCheckErrors(repoRoot, registry) {
  const errors = [...publicCostMetricsViolations(repoRoot)];
  try {
    errors.push(
      ...dailyCeilingDrift(registry, loadCostMetricsSnapshot(repoRoot))
    );
  } catch {}
  return errors;
}

export function publicCostMetricsViolations(repoRoot) {
  const path = join(repoRoot, COST_METRICS_PATH);
  if (!existsSync(path)) return [];
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return [`${COST_METRICS_PATH} is unreadable`];
  }
  if (VENDOR_SPEND_PUBLIC_KEY_RE.test(raw)) {
    return [
      `${COST_METRICS_PATH} must not contain vendor spend snapshots; move values to JovieInc/Ops ${COST_METRICS_PRIVATE_REL} and keep schema plus unit-free ratios here`,
    ];
  }
  const doc = JSON.parse(raw);
  for (const key of [
    'prodCdnRequests',
    'summerBlobOps',
    'cdnObservabilityUsd',
    'dailyLockedCeilings',
  ]) {
    if (doc[key] !== undefined && doc[key] !== null) {
      return [
        `${COST_METRICS_PATH} must not publish absolute cost levels (${key}); use private snapshot and public ratios`,
      ];
    }
  }
  return [];
}

function money(value) {
  return Number(value.toFixed(2));
}

function mean(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const nums = values.filter(value => typeof value === 'number');
  if (nums.length !== values.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

export function projectPeriodEnd(input) {
  const {
    spent,
    observedAt,
    periodStart,
    periodEnd,
    last7Daily,
    remainingDays,
  } = input ?? {};
  if (typeof spent !== 'number') return null;
  const pace = mean(last7Daily);
  if (pace !== null && typeof remainingDays === 'number')
    return money(spent + pace * remainingDays);
  const start = Date.parse(periodStart);
  const end = Date.parse(periodEnd);
  const at = Date.parse(observedAt);
  if (![start, end, at].every(Number.isFinite) || at <= start) return null;
  const elapsed = (at - start) / DAY_MS;
  const length = (end - start) / DAY_MS;
  if (elapsed <= 0 || length <= 0) return null;
  return money((spent / elapsed) * length);
}

export function costForecast(current, projected, budget, targetDate) {
  if (typeof current !== 'number' || typeof budget !== 'number') {
    return {
      value: current ?? null,
      slope7d: 0,
      projected: projected ?? null,
      targetDate,
      verdict: 'miss',
      checkpointDate: targetDate,
      checkpointProjected: projected ?? null,
      checkpointVerdict: 'miss',
      reason: 'measurement_gap',
    };
  }
  const over =
    current > budget || (typeof projected === 'number' && projected > budget);
  return {
    value: current,
    slope7d: 0,
    projected: projected ?? current,
    targetDate,
    verdict: over ? 'miss' : 'hit',
    checkpointDate: targetDate,
    checkpointProjected: projected ?? current,
    checkpointVerdict: over ? 'miss' : 'hit',
    reason: over
      ? current > budget
        ? 'over_budget'
        : 'projected_over'
      : 'on_pace',
  };
}

export function costRedFlag(entry) {
  const budget =
    typeof entry?.budget === 'number' ? entry.budget : entry?.target;
  const current = typeof entry?.current === 'number' ? entry.current : null;
  const projected =
    typeof entry?.forecast?.projected === 'number'
      ? entry.forecast.projected
      : null;
  if (typeof budget !== 'number' || current === null) {
    return { flag: false, reason: 'unknown', cutTarget: null };
  }
  const over = current > budget;
  const projectedOver = projected !== null && projected > budget;
  if (!over && !projectedOver)
    return { flag: false, reason: 'within_budget', cutTarget: null };
  const basis = Math.max(current, projected ?? current);
  return {
    flag: true,
    reason: over ? 'over_budget' : 'projected_over',
    cutTarget: money(basis / 2),
  };
}

export function lockCostLevel(previousCeiling, landed) {
  if (typeof landed !== 'number' || !Number.isFinite(landed) || landed < 0)
    return { ok: false, reason: 'landed level must be a non-negative number' };
  if (typeof previousCeiling === 'number' && landed > previousCeiling)
    return {
      ok: false,
      reason: 'shrink-only: landed above locked ceiling',
      ceiling: previousCeiling,
    };
  return { ok: true, ceiling: landed };
}

export function shrinkOnlyCeiling(accepted, current) {
  if (typeof accepted !== 'number')
    return typeof current === 'number' ? current : null;
  if (typeof current !== 'number') return accepted;
  return Math.min(accepted, current);
}

export function dailyCeilingDrift(registry, snap = {}) {
  const locked = snap.dailyLockedCeilings ?? {};
  return [
    ['cost-prod-cdn-requests', 'prodCdnRequests'],
    ['cost-summer-blob-ops', 'summerBlobOps'],
    ['cost-cdn-observability-usd', 'cdnObservabilityUsd'],
  ].flatMap(([id, key]) => {
    const accepted = locked[key];
    if (typeof accepted !== 'number') return [];
    const entry = (registry.entries ?? []).find(item => item.id === id);
    if (!entry) return [];
    const expected = shrinkOnlyCeiling(accepted, entry.current ?? null);
    return entry.lockedCeiling === expected && entry.target === expected
      ? []
      : [`${id}: shrink-only daily ceiling drift`];
  });
}

function baseEntry(fields) {
  return {
    direction: 'lower',
    lockRule: 'shrink-only',
    owner: 'jovie-ci',
    slaMinutes: 10080,
    kind: 'cost',
    freshness: 'live',
    freshnessSource: COST_METRICS_PATH,
    freshnessField: 'at',
    swarm: 'held',
    billingChange: 'tim-only',
    source: COST_METRICS_PATH,
    ...fields,
  };
}

export function costMetricSeeds(repoRoot, nowIso, registry = null) {
  const snap = loadCostMetricsSnapshot(repoRoot);
  const at = snap.at ?? nowIso;
  const vercel = snap.vercel ?? {};
  const neon = snap.neon ?? {};
  const ci = snap.ciMinutes ?? {};
  const model = snap.modelApi ?? {};
  const vercelProjected = projectPeriodEnd({
    spent: vercel.billedUsd,
    last7Daily: vercel.last7DailyUsd,
    remainingDays: vercel.remainingDays,
  });
  const neonProjected = projectPeriodEnd({
    spent: neon.spentUsd,
    observedAt: neon.observedAt,
    periodStart: neon.periodStart,
    periodEnd: neon.periodEnd,
  });
  const modelPace = mean(model.last7DailyUsd);
  const modelProjected =
    typeof model.spentUsd === 'number' && modelPace !== null
      ? money(
          model.spentUsd +
            modelPace *
              ((Date.parse(model.periodEnd) - Date.parse(at)) / DAY_MS)
        )
      : null;
  const ciCurrent =
    typeof ci.linuxMinutes === 'number' && typeof ci.macosMinutes === 'number'
      ? ci.linuxMinutes + ci.macosMinutes
      : null;
  const ciBudget =
    typeof ci.linuxBudget === 'number' && typeof ci.macosBudget === 'number'
      ? ci.linuxBudget + ci.macosBudget
      : null;
  return [
    baseEntry({
      id: 'cost-vercel-team',
      name: 'Vercel team spend',
      measures: 'Vercel team spend',
      current: vercel.billedUsd ?? null,
      target: vercel.budgetUsd ?? null,
      budget: vercel.budgetUsd ?? null,
      unit: 'usd',
      lastUpdated: at,
      linearIssue: vercel.linearIssue ?? null,
      forecast: costForecast(
        vercel.billedUsd ?? null,
        vercelProjected,
        vercel.budgetUsd ?? null,
        vercel.cycleEnd ?? '2027-01-13'
      ),
    }),
    baseEntry({
      id: 'cost-neon-org',
      name: 'Neon org spend',
      measures: 'Neon org invoice usage',
      current: neon.spentUsd ?? null,
      target: neon.budgetUsd ?? null,
      budget: neon.budgetUsd ?? null,
      unit: 'usd',
      lastUpdated: neon.observedAt ?? at,
      linearIssue: neon.linearIssue ?? null,
      forecast: costForecast(
        neon.spentUsd ?? null,
        neonProjected,
        neon.budgetUsd ?? null,
        '2027-01-01'
      ),
    }),
    baseEntry({
      id: 'cost-ci-minutes',
      name: 'CI minutes',
      measures: 'GHA Linux+macOS min',
      current: ciCurrent,
      target: ciBudget,
      budget: ciBudget,
      unit: 'minutes',
      lastUpdated: at,
      measurementGap: ciCurrent === null,
      forecast: costForecast(ciCurrent, null, ciBudget, '2026-12-31'),
    }),
    baseEntry({
      id: 'cost-model-api',
      name: 'Model and API spend',
      measures: 'AI Gateway UTC-month spend',
      current: model.spentUsd ?? null,
      target: model.budgetUsd ?? null,
      budget: model.budgetUsd ?? null,
      unit: 'usd',
      lastUpdated: at,
      linearIssue: model.linearIssue ?? null,
      forecast: costForecast(
        model.spentUsd ?? null,
        modelProjected,
        model.budgetUsd ?? null,
        '2026-12-31'
      ),
    }),
    ...dailyCostSeeds(snap, at, registry),
  ].map(entry => ({
    ...entry,
    lockedCeiling: entry.lockedCeiling ?? null,
    redFlag: costRedFlag(entry),
  }));
}

function dailyCostSeeds(snap, at, registry) {
  return [
    [
      'cost-prod-cdn-requests',
      'Daily prod CDN requests',
      'requests',
      'prodCdnRequests',
    ],
    ['cost-summer-blob-ops', 'Summer Blob ops', 'operations', 'summerBlobOps'],
    [
      'cost-cdn-observability-usd',
      'CDN+obs $/day',
      'usd',
      'cdnObservabilityUsd',
    ],
  ].map(([id, name, unit, key]) => {
    const current = typeof snap[key] === 'number' ? snap[key] : null;
    const last7 = String(snap[`${key}Last7`] ?? '');
    const pace = mean(last7 ? last7.split(',').map(Number) : []);
    const projected =
      pace === null ? current : unit === 'usd' ? money(pace) : Math.round(pace);
    let accepted = snap?.dailyLockedCeilings?.[key];
    const prior = registry?.entries?.find(e => e.id === id)?.lockedCeiling;
    if (typeof prior === 'number') {
      accepted =
        typeof accepted === 'number' ? Math.min(accepted, prior) : prior;
    }
    const lockedCeiling = shrinkOnlyCeiling(accepted, current);
    return baseEntry({
      id,
      name,
      measures: `${name}, last closed PT day`,
      current,
      target: lockedCeiling,
      budget: lockedCeiling,
      unit,
      lastUpdated: at,
      lockedCeiling,
      forecast: costForecast(current, projected, lockedCeiling, '2026-12-31'),
    });
  });
}

export function applyCostForecasts(built, costs) {
  const costById = new Map(costs.map(entry => [entry.id, entry]));
  built.entries = built.entries.map(entry => {
    const cost = costById.get(entry.id);
    return cost
      ? { ...entry, forecast: cost.forecast, redFlag: cost.redFlag }
      : entry;
  });
  return built;
}

export function missingCostMetrics(seen) {
  return COST_METRIC_IDS.filter(id => !seen.has(id)).map(
    id => `cost metric ${id} is not registered`
  );
}

export function emitCostMetrics(registry) {
  return (registry.entries ?? [])
    .filter(entry => entry.kind === 'cost')
    .map(entry => ({
      id: entry.id,
      name: entry.name,
      direction: entry.direction,
      lockRule: entry.lockRule ?? 'shrink-only',
      current: entry.current,
      value: entry.current ?? null,
      projection: entry.forecast?.projected ?? null,
      budget: entry.budget ?? entry.target,
      target: entry.target,
      unit: entry.unit,
      lastUpdated: entry.lastUpdated,
      freshness: entry.freshness,
      forecast: entry.forecast,
      redFlag: entry.redFlag ?? costRedFlag(entry),
      lockedCeiling: entry.lockedCeiling ?? null,
    }));
}
