/**
 * Cost ratchets on the factory registry (CAMT-90).
 *
 * Each cost entry has a budget and a period projection. Over budget, or
 * projected over, is a red flag: cut target defaults to half. A landed cut
 * locks the new level shrink-only. This module never changes billing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const COST_METRICS_PATH = 'docs/metrics/factory-cost-metrics.json';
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

function money(value) {
  return Number(value.toFixed(2));
}

function mean(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const nums = values.filter(value => typeof value === 'number');
  if (nums.length !== values.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

/**
 * @param {{
 *   spent?: number | null,
 *   observedAt?: string,
 *   periodStart?: string,
 *   periodEnd?: string,
 *   last7Daily?: number[],
 *   remainingDays?: number,
 * }} input
 */
export function projectPeriodEnd({
  spent,
  observedAt,
  periodStart,
  periodEnd,
  last7Daily,
  remainingDays,
} = {}) {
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

/** Lock a landed cut. The ceiling may only shrink. */
export function lockCostLevel(previousCeiling, landed) {
  if (typeof landed !== 'number' || !Number.isFinite(landed) || landed < 0)
    return { ok: false, reason: 'landed level must be a non-negative number' };
  if (typeof previousCeiling === 'number' && landed > previousCeiling) {
    return {
      ok: false,
      reason: 'shrink-only: landed level is above the locked ceiling',
      ceiling: previousCeiling,
    };
  }
  return { ok: true, ceiling: landed };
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
    ...fields,
  };
}

export function costMetricSeeds(repoRoot, nowIso) {
  const snap = existsSync(join(repoRoot, COST_METRICS_PATH))
    ? readJson(repoRoot, COST_METRICS_PATH)
    : {};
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
      measures: `Vercel team ${vercel.teamId ?? 'unknown'} billed cycle spend. Spend cap stays as set.`,
      current: vercel.billedUsd ?? null,
      target: vercel.budgetUsd ?? null,
      budget: vercel.budgetUsd ?? null,
      unit: 'usd',
      source: COST_METRICS_PATH,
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
      measures: `Neon org ${neon.orgId ?? 'unknown'} current-invoice usage. Spending limit stays as set.`,
      current: neon.spentUsd ?? null,
      target: neon.budgetUsd ?? null,
      budget: neon.budgetUsd ?? null,
      unit: 'usd',
      source: COST_METRICS_PATH,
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
      measures:
        'Jovie GitHub Actions Linux and macOS minutes for the calendar month. Unknown stays unknown.',
      current: ciCurrent,
      target: ciBudget,
      budget: ciBudget,
      unit: 'minutes',
      source: COST_METRICS_PATH,
      lastUpdated: at,
      measurementGap: ciCurrent === null,
      forecast: costForecast(ciCurrent, null, ciBudget, '2026-12-31'),
    }),
    baseEntry({
      id: 'cost-model-api',
      name: 'Model and API spend',
      measures:
        'Vercel AI Gateway UTC-month spend. Other direct model/API keys stay unknown until read. Budget stays as set.',
      current: model.spentUsd ?? null,
      target: model.budgetUsd ?? null,
      budget: model.budgetUsd ?? null,
      unit: 'usd',
      source: COST_METRICS_PATH,
      lastUpdated: at,
      linearIssue: model.linearIssue ?? null,
      forecast: costForecast(
        model.spentUsd ?? null,
        modelProjected,
        model.budgetUsd ?? null,
        '2026-12-31'
      ),
    }),
    ...dailyCostSeeds(snap.daily ?? {}, at),
  ].map(entry => ({
    ...entry,
    lockedCeiling: entry.lockedCeiling ?? null,
    redFlag: costRedFlag(entry),
  }));
}

function dailyProjected(row, unit) {
  const pace = mean(row.last7Daily);
  if (pace === null)
    return typeof row.current === 'number' ? row.current : null;
  return unit === 'usd' ? money(pace) : Math.round(pace);
}

function dailyCostSeed(id, name, measures, row, unit, at) {
  const current = typeof row?.current === 'number' ? row.current : null;
  const projected = dailyProjected(row ?? {}, unit);
  return baseEntry({
    id,
    name,
    measures,
    current,
    target: current,
    budget: current,
    unit,
    source: COST_METRICS_PATH,
    lastUpdated: at,
    measurementGap: current === null,
    lockedCeiling: current,
    forecast: costForecast(current, projected, current, '2026-12-31'),
  });
}

function dailyCostSeeds(daily, at) {
  return [
    dailyCostSeed(
      'cost-prod-cdn-requests',
      'Daily prod CDN requests',
      'Jovie production CDN requests for the last closed PT day. Shrink-only hold is the closed-day count.',
      daily.prodCdnRequests,
      'requests',
      at
    ),
    dailyCostSeed(
      'cost-summer-blob-ops',
      'Summer Blob ops',
      'Team FOCUS Blob Simple plus Advanced ops for the last closed PT day. Store-tagged Summer ops stay unread.',
      daily.summerBlobOps,
      'operations',
      at
    ),
    dailyCostSeed(
      'cost-cdn-observability-usd',
      'CDN plus observability $/day',
      'CDN Requests plus Observability Events billed USD for the last closed PT day. Spend caps stay as set.',
      daily.cdnObservabilityUsd,
      'usd',
      at
    ),
  ];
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
