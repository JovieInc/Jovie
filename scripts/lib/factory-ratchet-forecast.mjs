/** Current-pace forecasts for the factory ratchet registry (CAMT-90). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { namedMetricSeeds } from './factory-ratchet-named.mjs';

export const HISTORY_PATH = 'docs/metrics/factory-metric-history.json';
export const INITIATIVES_PATH = '.github/factory/initiatives.json';
export const CHECKPOINT_DATE = '2027-01-17';
export const KILL_DATE = '2027-02-01';
export const MISS_OPTIONS = Object.freeze([
  'cut scope',
  'make the process faster',
  'add resources',
]);
export const FORECAST_FIELDS = Object.freeze([
  'value',
  'slope7d',
  'projected',
  'targetDate',
  'verdict',
]);
export const RED_FLAG_THRESHOLD = Object.freeze({
  method: 'z-score',
  z: 3,
  baselineDays: 7,
  scaleFraction: 0.1,
  minScale: 1e-9,
});

const DAY_MS = 86_400_000;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readJson(repoRoot, path) {
  return JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
}

export function numericValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!isRecord(value)) return null;
  if ('mergeGroupSeconds' in value || 'pullRequestSeconds' in value) {
    if (typeof value.mergeGroupSeconds === 'number')
      return value.mergeGroupSeconds;
    return null;
  }
  if (typeof value.count === 'number') return value.count;
  if (typeof value.keys === 'number') return value.keys;
  if (typeof value.length === 'number') return value.length;
  if (typeof value.files === 'number') return value.files;
  if (typeof value.entries === 'number') return value.entries;
  if (typeof value.metrics === 'number') return value.metrics;
  return null;
}

export function daysUntil(fromMs, date) {
  const target = Date.parse(
    date.length === 10 ? `${date}T00:00:00.000Z` : date
  );
  if (!Number.isFinite(target) || !Number.isFinite(fromMs)) return 0;
  return (target - fromMs) / DAY_MS;
}

export function meetsTarget(direction, current, target) {
  const value = numericValue(current);
  if (value === null) return false;
  if (typeof target === 'number') {
    return direction === 'higher' ? value >= target : value <= target;
  }
  if (isRecord(target)) {
    if (isRecord(current)) {
      if (
        target.pullRequestSeconds != null &&
        (current.pullRequestSeconds == null ||
          current.pullRequestSeconds > target.pullRequestSeconds)
      )
        return false;
      if (
        target.mergeGroupSeconds != null &&
        current.mergeGroupSeconds != null &&
        current.mergeGroupSeconds > target.mergeGroupSeconds
      )
        return false;
      return current.measurementGap !== true;
    }
    return false;
  }
  if (typeof target === 'string' && /convert except Lighthouse/iu.test(target))
    return value <= 1;
  if (typeof target === 'string' && /floor only moves/iu.test(target))
    return value !== null;
  if (direction === 'higher') return value > 0;
  return value !== null;
}

export function slope7d(current, prior) {
  const now = numericValue(current);
  const then = numericValue(prior);
  if (now === null || then === null) return 0;
  return Number(((now - then) / 7).toFixed(6));
}

export function projectValue(current, slope, days) {
  const value = numericValue(current);
  if (value === null) return null;
  return Number((value + slope * days).toFixed(6));
}

function isCheckTime(value) {
  return (
    isRecord(value) &&
    ('pullRequestSeconds' in value || 'mergeGroupSeconds' in value)
  );
}

function projectDim(current, prior, days) {
  if (typeof current !== 'number') return current ?? null;
  const then = typeof prior === 'number' ? prior : current;
  return Number((current + ((current - then) / 7) * days).toFixed(6));
}

export function projectMetric(current, prior, slope, days) {
  if (!isCheckTime(current)) return projectValue(current, slope, days);
  const sample = isRecord(prior) ? prior : current;
  return {
    ...current,
    pullRequestSeconds: projectDim(
      current.pullRequestSeconds,
      sample.pullRequestSeconds,
      days
    ),
    mergeGroupSeconds: projectDim(
      current.mergeGroupSeconds,
      sample.mergeGroupSeconds,
      days
    ),
  };
}

export function hydrateNamedCurrents(registry, repoRoot, nowMs = Date.now()) {
  const seeds = namedMetricSeeds(
    repoRoot,
    new Date(nowMs).toISOString(),
    registry
  );
  const byId = new Map(seeds.map(seed => [seed.id, seed]));
  return {
    ...registry,
    entries: (registry.entries ?? []).map(entry => {
      const seed = byId.get(entry.id);
      if (!seed) return entry;
      return {
        ...entry,
        current: seed.current,
        lastUpdated: seed.lastUpdated,
      };
    }),
  };
}

export function forecastMetric(entry, history, nowMs = Date.now()) {
  const sample = history?.samples?.[entry.id] ?? {};
  const prior = sample.prior ?? entry.current;
  const slope = slope7d(entry.current, prior);
  const targetDate = entry.targetDate || KILL_DATE;
  const days = Math.max(daysUntil(nowMs, targetDate), 0);
  const projected = projectMetric(entry.current, prior, slope, days);
  const gap =
    entry.measurementGap === true ||
    entry.current == null ||
    (isRecord(entry.current) && entry.current.measurementGap === true);
  const projectedHit =
    !gap &&
    meetsTarget(entry.direction, projected ?? entry.current, entry.target);
  const checkpointDays = Math.max(daysUntil(nowMs, CHECKPOINT_DATE), 0);
  const checkpointProjected = projectMetric(
    entry.current,
    prior,
    slope,
    checkpointDays
  );
  const checkpointHit =
    !gap &&
    meetsTarget(
      entry.direction,
      checkpointProjected ?? entry.current,
      entry.target
    );
  return {
    value: entry.current,
    slope7d: slope,
    projected,
    targetDate,
    verdict: projectedHit ? 'hit' : 'miss',
    checkpointDate: CHECKPOINT_DATE,
    checkpointProjected,
    checkpointVerdict: checkpointHit ? 'hit' : 'miss',
    reason: gap
      ? 'measurement_gap'
      : projectedHit
        ? 'on_pace'
        : 'projected_miss',
  };
}

export function initiativeProgress(status, progressRatio) {
  if (typeof progressRatio === 'number') return progressRatio;
  const key = String(status || '').toLowerCase();
  if (key === 'done' || key === 'completed') return 1;
  if (key === 'merging') return 0.9;
  if (key === 'validating' || key === 'in progress') return 0.5;
  return 0;
}

export function forecastInitiative(item, nowMs = Date.now()) {
  const dueDate = item.dueDate || item.targetDate;
  const progress = initiativeProgress(item.status, item.progressRatio);
  const startMs = Date.parse(item.startDate || item.createdAt || '');
  const elapsedDays = Number.isFinite(startMs)
    ? Math.max((nowMs - startMs) / DAY_MS, 1 / 24)
    : 1;
  const remaining = Math.max(1 - progress, 0);
  const pace = progress / elapsedDays;
  let projectedCompletion = null;
  if (remaining <= 0) {
    projectedCompletion = new Date(nowMs).toISOString();
  } else if (pace > 0) {
    projectedCompletion = new Date(
      nowMs + (remaining / pace) * DAY_MS
    ).toISOString();
  }
  const dueMs = Date.parse(
    dueDate && dueDate.length === 10
      ? `${dueDate}T23:59:59.000Z`
      : dueDate || ''
  );
  const overdue = Number.isFinite(dueMs) && nowMs > dueMs && remaining > 0;
  const late =
    projectedCompletion !== null &&
    Number.isFinite(dueMs) &&
    Date.parse(projectedCompletion) > dueMs;
  const miss =
    remaining > 0 && (overdue || late || projectedCompletion === null);
  return {
    ...item,
    progress,
    pacePerDay: Number(pace.toFixed(6)),
    projectedCompletion,
    verdict: miss ? 'miss' : 'hit',
    reason: miss
      ? overdue
        ? 'overdue'
        : projectedCompletion === null
          ? 'no_pace'
          : 'projected_miss'
      : 'on_pace',
  };
}

export function loadHistory(repoRoot) {
  if (!existsSync(join(repoRoot, HISTORY_PATH))) return { samples: {} };
  return readJson(repoRoot, HISTORY_PATH);
}

export function loadInitiatives(repoRoot) {
  if (!existsSync(join(repoRoot, INITIATIVES_PATH))) return { entries: [] };
  return readJson(repoRoot, INITIATIVES_PATH);
}

export function companyProgress(entries) {
  const named = (entries ?? []).filter(
    entry =>
      entry.kind === 'named-metric' ||
      entry.kind === 'performance' ||
      entry.kind === 'reliability' ||
      entry.kind === 'quality' ||
      entry.kind === 'marketing'
  );
  if (named.length === 0) return 0;
  const hits = named.filter(entry => entry.forecast?.verdict === 'hit').length;
  return hits / named.length;
}

export function attachForecasts(registry, repoRoot, nowMs = Date.now()) {
  const hydrated = hydrateNamedCurrents(registry, repoRoot, nowMs);
  const history = loadHistory(repoRoot);
  const initiatives = loadInitiatives(repoRoot);
  const entries = (hydrated.entries ?? []).map(entry => ({
    ...entry,
    forecast: forecastMetric(entry, history, nowMs),
  }));
  const namedProgress = companyProgress(entries);
  const forecastInitiatives = (initiatives.entries ?? []).map(item => {
    const seeded =
      item.kind === 'checkpoint' || item.kind === 'kill-date'
        ? {
            ...item,
            progressRatio: namedProgress,
            startDate: item.startDate || history.priorAt || '2026-12-23',
          }
        : item;
    return forecastInitiative(seeded, nowMs);
  });
  return {
    ...hydrated,
    entries,
    initiatives: forecastInitiatives,
    missOptions: [...MISS_OPTIONS],
    redFlagThreshold: registry.redFlagThreshold ?? { ...RED_FLAG_THRESHOLD },
  };
}

export function missingForecasts(registry) {
  const errors = [];
  for (const entry of registry?.entries ?? []) {
    const forecast = entry?.forecast;
    if (!isRecord(forecast)) {
      errors.push(`${entry?.id ?? 'entry'}: forecast is required`);
      continue;
    }
    for (const field of FORECAST_FIELDS) {
      if (forecast[field] === undefined)
        errors.push(`${entry.id}: forecast.${field} is required`);
    }
    if (forecast.verdict !== 'hit' && forecast.verdict !== 'miss')
      errors.push(`${entry.id}: forecast.verdict must be hit|miss`);
  }
  if (!Array.isArray(registry?.initiatives))
    errors.push('initiatives forecast list is required');
  for (const item of registry?.initiatives ?? []) {
    if (item.verdict !== 'hit' && item.verdict !== 'miss')
      errors.push(`${item.id}: initiative verdict must be hit|miss`);
    if (item.projectedCompletion === undefined)
      errors.push(`${item.id}: projectedCompletion is required`);
  }
  const threshold = registry?.redFlagThreshold;
  if (!isRecord(threshold)) {
    errors.push('redFlagThreshold is required');
  } else if (
    threshold.method !== 'z-score' &&
    threshold.method !== 'change-point'
  ) {
    errors.push('redFlagThreshold.method must be z-score or change-point');
  } else if (!(typeof threshold.z === 'number' && threshold.z > 0)) {
    errors.push('redFlagThreshold.z must be a positive number');
  }
  return errors;
}

export function projectedMisses(registry) {
  const misses = [];
  for (const entry of registry?.entries ?? []) {
    if (entry?.forecast?.verdict === 'miss') {
      misses.push({
        id: entry.id,
        kind: entry.kind,
        reason: entry.forecast.reason,
        projected: entry.forecast.projected,
        targetDate: entry.forecast.targetDate,
      });
    }
  }
  for (const item of registry?.initiatives ?? []) {
    if (item?.verdict === 'miss') {
      misses.push({
        id: item.id,
        kind: item.kind,
        reason: item.reason,
        projected: item.projectedCompletion,
        targetDate: item.dueDate || item.targetDate,
      });
    }
  }
  return misses;
}

export function missDetail(miss) {
  return [
    `projected miss ${miss.id}: ${miss.reason}`,
    `options: ${MISS_OPTIONS.join('; ')}`,
  ].join('. ');
}
