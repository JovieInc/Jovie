#!/usr/bin/env node
/** Factory ratchet, named-metric, and cost registry (CAMT-90). */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadRegistry as loadAutomationRegistry } from './automation-registry.mjs';
import {
  applyCostForecasts,
  costMetricSeeds,
  emitCostMetrics,
  missingCostMetrics,
} from './factory-cost-ratchets.mjs';
import {
  attachForecasts,
  INITIATIVES_PATH,
  missingForecasts,
} from './factory-ratchet-forecast.mjs';
import { namedMetricSeeds } from './factory-ratchet-named.mjs';
import {
  discoverRatchetPaths,
  EMIT_PATH,
  NAMED_METRIC_IDS,
  REGISTRY_PATH,
  REGISTRY_SCHEMA,
  REQUIRED_FIELDS,
  ratchetIdForPath,
} from './factory-ratchet-paths.mjs';
import {
  serializeEmit,
  serializeRegistry,
} from './factory-ratchet-serialize.mjs';

export { namedMetricSeeds } from './factory-ratchet-named.mjs';
export {
  AGENTS_MAP_PATH,
  COST_METRIC_IDS,
  DESIGN_SYSTEM_COMPILE_PATH,
  DOC_FRESHNESS_PATH,
  discoverRatchetPaths,
  EMIT_PATH,
  isRatchetPath,
  listTrackedFiles,
  NAMED_METRIC_IDS,
  NAMED_METRICS_PATH,
  REGISTRY_PATH,
  REGISTRY_SCHEMA,
  REQUIRED_FIELDS,
  ratchetIdForPath,
  SHIPPING_SLO_BASELINE_PATH,
  SHIPPING_SLO_LATEST_PATH,
} from './factory-ratchet-paths.mjs';
export {
  serializeEmit,
  serializeRegistry,
} from './factory-ratchet-serialize.mjs';

const DIRECTIONS = new Set(['higher', 'lower']);
const KINDS = new Set(['named-metric', 'ratchet', 'cost']);
const FRESHNESS = new Set(['live', 'lockfile', 'registry']);

export function readJson(repoRoot, path) {
  return JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));
}

export function loadRegistry(repoRoot) {
  return readJson(repoRoot, REGISTRY_PATH);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isoTime(value) {
  if (!nonEmpty(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function summarizeLockfile(value) {
  if (!isRecord(value) && !Array.isArray(value)) return value ?? null;
  if (Array.isArray(value)) return { length: value.length };
  if (typeof value.count === 'number') return value.count;
  if (typeof value.maxAllowedFlakyTests === 'number')
    return value.maxAllowedFlakyTests;
  if (typeof value.p95GateSeconds === 'number') return value.p95GateSeconds;
  if (isRecord(value.slo) && typeof value.slo.p95GateSeconds === 'number')
    return value.slo.p95GateSeconds;
  if (typeof value.duplicateLinearKeys === 'number')
    return {
      duplicateLinearKeys: value.duplicateLinearKeys,
      headsOverRepairBudget: value.headsOverRepairBudget ?? null,
    };
  if (isRecord(value.files)) return { files: Object.keys(value.files).length };
  if (isRecord(value.entries))
    return { entries: Object.keys(value.entries).length };
  if (isRecord(value.metrics))
    return { metrics: Object.keys(value.metrics).length };
  return { keys: Object.keys(value).length };
}

export function lockfileLastUpdated(value, fallback) {
  if (!isRecord(value)) return fallback;
  for (const key of ['updatedAt', 'lockedAt', 'measuredAt', 'at', 'updated']) {
    if (isoTime(value[key]) !== null) {
      const raw = String(value[key]);
      return raw.length === 10 ? `${raw}T00:00:00.000Z` : raw;
    }
  }
  return fallback;
}

export function validateEntry(entry, at = 'entry') {
  const errors = [];
  if (!isRecord(entry)) return [`${at}: must be an object`];
  for (const field of REQUIRED_FIELDS) {
    if (entry[field] === undefined || entry[field] === '')
      errors.push(`${at}: ${field} is required`);
  }
  if (entry.id !== undefined && !nonEmpty(entry.id))
    errors.push(`${at}: id must be a non-empty string`);
  if (entry.direction !== undefined && !DIRECTIONS.has(entry.direction))
    errors.push(`${at}: direction must be higher|lower`);
  if (entry.kind !== undefined && !KINDS.has(entry.kind))
    errors.push(`${at}: kind must be named-metric|ratchet|cost`);
  if (
    entry.slaMinutes !== undefined &&
    !(Number.isInteger(entry.slaMinutes) && entry.slaMinutes > 0)
  )
    errors.push(`${at}: slaMinutes must be a positive integer`);
  if (entry.lastUpdated !== undefined && isoTime(entry.lastUpdated) === null)
    errors.push(`${at}: lastUpdated must be an ISO timestamp`);
  if (entry.freshness !== undefined && !FRESHNESS.has(entry.freshness))
    errors.push(`${at}: freshness must be live|lockfile|registry`);
  if (entry.kind === 'ratchet' && !nonEmpty(entry.source))
    errors.push(`${at}: ratchet source path is required`);
  return errors;
}

export function validateRegistry(registry) {
  const errors = [];
  if (!isRecord(registry)) return ['registry must be an object'];
  if (registry.schema !== REGISTRY_SCHEMA)
    errors.push(`schema must be ${REGISTRY_SCHEMA}`);
  if (!Array.isArray(registry.entries))
    return [...errors, 'entries must be an array'];
  const seen = new Set();
  for (const [index, entry] of registry.entries.entries()) {
    const at = `entries[${index}]${entry?.id ? ` (${entry.id})` : ''}`;
    errors.push(...validateEntry(entry, at));
    if (entry?.id) {
      if (seen.has(entry.id)) errors.push(`${at}: duplicate id`);
      seen.add(entry.id);
    }
  }
  for (const id of NAMED_METRIC_IDS) {
    if (!seen.has(id)) errors.push(`named metric ${id} is not registered`);
  }
  errors.push(...missingCostMetrics(seen));
  return errors;
}

export function missingRegistrations(registry, discoveredPaths) {
  const registered = new Set(
    (registry?.entries ?? [])
      .filter(entry => entry?.kind === 'ratchet')
      .map(entry => entry.source)
  );
  return discoveredPaths.filter(path => !registered.has(path));
}

export function staleLiveMetrics(registry, repoRoot, now = Date.now()) {
  const stale = [];
  for (const entry of registry?.entries ?? []) {
    if (entry?.kind !== 'named-metric' && entry?.kind !== 'cost') continue;
    if (entry.freshness !== 'live') continue;
    const source = entry.freshnessSource || entry.source;
    const field = entry.freshnessField || 'at';
    if (!nonEmpty(source) || !existsSync(join(repoRoot, source))) {
      stale.push({
        id: entry.id,
        reason: `live source ${source || '(missing)'} is unreadable`,
      });
      continue;
    }
    let stamp;
    try {
      const json = readJson(repoRoot, source);
      stamp = json?.[field];
    } catch {
      stale.push({ id: entry.id, reason: `live source ${source} is invalid` });
      continue;
    }
    const ms = isoTime(stamp);
    if (ms === null) {
      stale.push({
        id: entry.id,
        reason: `live source ${source} has no ${field} timestamp`,
      });
      continue;
    }
    const ageMinutes = (now - ms) / 60_000;
    if (ageMinutes > entry.slaMinutes) {
      stale.push({
        id: entry.id,
        reason: `${source} is ${Math.round(ageMinutes)}m old; SLA is ${entry.slaMinutes}m`,
        ageMinutes,
      });
    }
  }
  return stale;
}

export function buildRegistry(repoRoot, { now = new Date() } = {}) {
  const nowIso = now.toISOString();
  const discovered = discoverRatchetPaths(repoRoot);
  const named = namedMetricSeeds(repoRoot, nowIso);
  const costs = costMetricSeeds(repoRoot, nowIso);
  const ratchets = discovered.map(path => {
    let parsed = null;
    try {
      parsed = readJson(repoRoot, path);
    } catch {
      parsed = null;
    }
    return {
      id: ratchetIdForPath(path),
      name: path,
      measures: `Shrink-only or lockfile ratchet at ${path}`,
      direction: 'lower',
      current: summarizeLockfile(parsed),
      target: 'floor only moves in the allowed direction',
      owner: 'jovie-ci',
      source: path,
      lastUpdated: lockfileLastUpdated(parsed, nowIso),
      slaMinutes: 129600,
      kind: 'ratchet',
      freshness: 'lockfile',
    };
  });
  return applyCostForecasts(
    attachForecasts(
      {
        schema: REGISTRY_SCHEMA,
        updatedAt: nowIso,
        comment:
          'Factory ratchet and optimized-metric registry (CAMT-90). Named metrics and every discovered ratchet lockfile. Checks: scripts/factory-ratchet-registry-check.mjs. Board/Ovie emit: docs/metrics/factory-ratchets-latest.json.',
        entries: [...named, ...costs, ...ratchets],
      },
      repoRoot,
      now.getTime()
    ),
    costs
  );
}

export function emitRegistry(registry, repoRoot) {
  const named = (registry.entries ?? []).filter(
    entry => entry.kind === 'named-metric'
  );
  return {
    schema: REGISTRY_SCHEMA,
    emittedAt: registry.updatedAt,
    registryPath: REGISTRY_PATH,
    namedMetrics: named.map(entry => ({
      id: entry.id,
      name: entry.name,
      measures: entry.measures,
      direction: entry.direction,
      current: entry.current,
      target: entry.target,
      owner: entry.owner,
      source: entry.source,
      lastUpdated: entry.lastUpdated,
      slaMinutes: entry.slaMinutes,
      freshness: entry.freshness,
      forecast: entry.forecast,
    })),
    costMetrics: emitCostMetrics(registry),
    ratchetCount: (registry.entries ?? []).filter(
      entry => entry.kind === 'ratchet'
    ).length,
    ratchetForecasts: (registry.entries ?? [])
      .filter(entry => entry.kind === 'ratchet')
      .map(entry => ({
        id: entry.id,
        current: entry.current,
        direction: entry.direction,
        lastUpdated: entry.lastUpdated,
        freshness: entry.freshness,
        forecast: entry.forecast,
      })),
    initiatives: registry.initiatives ?? [],
    missOptions: registry.missOptions ?? [],
    redFlagThreshold: registry.redFlagThreshold ?? null,
    ovie: {
      schema: 'jovie.factory-ratchets.ovie/v1',
      metrics: named.map(entry => ({
        id: entry.id,
        name: entry.name,
        current: entry.current,
        target: entry.target,
        direction: entry.direction,
        lastUpdated: entry.lastUpdated,
        freshness: entry.freshness,
        slope7d: entry.forecast?.slope7d ?? null,
        projected: entry.forecast?.projected ?? null,
        targetDate: entry.forecast?.targetDate ?? null,
        verdict: entry.forecast?.verdict ?? null,
      })),
      initiatives: (registry.initiatives ?? []).map(item => ({
        id: item.id,
        name: item.name,
        dueDate: item.dueDate,
        progress: item.progress,
        projectedCompletion: item.projectedCompletion,
        verdict: item.verdict,
      })),
    },
  };
}

export function writeRegistry(repoRoot, registry) {
  mkdirSync(join(repoRoot, dirname(REGISTRY_PATH)), { recursive: true });
  mkdirSync(join(repoRoot, dirname(EMIT_PATH)), { recursive: true });
  writeFileSync(join(repoRoot, REGISTRY_PATH), serializeRegistry(registry));
  writeFileSync(
    join(repoRoot, EMIT_PATH),
    serializeEmit(emitRegistry(registry, repoRoot))
  );
}

export function checkRegistry(repoRoot) {
  const errors = [];
  if (!existsSync(join(repoRoot, REGISTRY_PATH))) {
    return [`missing ${REGISTRY_PATH}`];
  }
  let registry;
  try {
    registry = loadRegistry(repoRoot);
  } catch (error) {
    return [`${REGISTRY_PATH} is invalid JSON: ${error.message}`];
  }
  errors.push(...validateRegistry(registry));
  const discovered = discoverRatchetPaths(repoRoot);
  for (const path of missingRegistrations(registry, discovered)) {
    errors.push(`unregistered ratchet ${path}`);
  }
  const registeredRatchets = new Set(
    (registry.entries ?? [])
      .filter(entry => entry.kind === 'ratchet')
      .map(entry => entry.source)
  );
  for (const path of registeredRatchets) {
    if (!discovered.includes(path) && !existsSync(join(repoRoot, path)))
      errors.push(`registered ratchet ${path} is missing from the tree`);
  }
  if (!existsSync(join(repoRoot, EMIT_PATH)))
    errors.push(`missing emit ${EMIT_PATH}`);
  errors.push(...missingForecasts(registry));
  if (!existsSync(join(repoRoot, INITIATIVES_PATH)))
    errors.push(`missing ${INITIATIVES_PATH}`);
  return errors;
}

/** Factory SLA registry. Loops reuse automation-registry max staleness. */
export const SLA_SCHEMA = 'jovie.factory-heartbeat-slas/v1';
export const SLA_PATH = '.github/factory/heartbeat-slas.json';

export const REQUIRED_SUBJECTS = Object.freeze([
  'project-thread',
  'merge-queue',
]);

export function loadSlaRegistry(repoRoot) {
  return JSON.parse(readFileSync(join(repoRoot, SLA_PATH), 'utf8'));
}

export function validateSlaRegistry(registry) {
  const errors = [];
  if (!isRecord(registry)) return ['SLA registry must be an object'];
  if (registry.schema !== SLA_SCHEMA)
    errors.push(`schema must be ${SLA_SCHEMA}`);
  if (!Array.isArray(registry.subjects))
    return [...errors, 'subjects must be an array'];
  const seen = new Set();
  for (const [index, subject] of registry.subjects.entries()) {
    const at = `subjects[${index}]${subject?.id ? ` (${subject.id})` : ''}`;
    if (!isRecord(subject)) {
      errors.push(`${at}: must be an object`);
      continue;
    }
    for (const field of ['id', 'kind', 'slaMinutes', 'heal', 'owner']) {
      if (subject[field] === undefined || subject[field] === '')
        errors.push(`${at}: ${field} is required`);
    }
    if (
      subject.slaMinutes !== undefined &&
      !(Number.isInteger(subject.slaMinutes) && subject.slaMinutes > 0)
    )
      errors.push(`${at}: slaMinutes must be a positive integer`);
    if (subject.id) {
      if (seen.has(subject.id)) errors.push(`${at}: duplicate id`);
      seen.add(subject.id);
    }
  }
  for (const id of REQUIRED_SUBJECTS) {
    if (!seen.has(id)) errors.push(`required subject ${id} has no SLA`);
  }
  return errors;
}

export function loopsMissingSla(automationRegistry) {
  const missing = [];
  for (const entry of automationRegistry?.entries ?? []) {
    if (entry?.status !== 'live') continue;
    const max = entry.maxStalenessMinutes;
    const silence = entry.heartbeat?.maxSilenceMinutes;
    if (
      !(Number.isInteger(max) && max > 0) &&
      !(Number.isInteger(silence) && silence > 0)
    ) {
      missing.push(entry.id ?? '(unnamed)');
    }
  }
  return missing;
}

export function metricsMissingSla(ratchetRegistry) {
  return (ratchetRegistry?.entries ?? [])
    .filter(
      entry => !(Number.isInteger(entry?.slaMinutes) && entry.slaMinutes > 0)
    )
    .map(entry => entry?.id ?? '(unnamed)');
}

export function checkHeartbeatSla(repoRoot) {
  const errors = [];
  if (!existsSync(join(repoRoot, SLA_PATH))) return [`missing ${SLA_PATH}`];
  let sla;
  try {
    sla = loadSlaRegistry(repoRoot);
  } catch (error) {
    return [`${SLA_PATH} is invalid JSON: ${error.message}`];
  }
  errors.push(...validateSlaRegistry(sla));

  let ratchets;
  try {
    ratchets = loadRegistry(repoRoot);
  } catch (error) {
    errors.push(`ratchet registry unreadable: ${error.message}`);
    ratchets = { entries: [] };
  }
  for (const id of metricsMissingSla(ratchets)) {
    errors.push(`metric ${id} has no SLA`);
  }

  let automations;
  try {
    automations = loadAutomationRegistry(repoRoot);
  } catch (error) {
    errors.push(`automation registry unreadable: ${error.message}`);
    automations = { entries: [] };
  }
  for (const id of loopsMissingSla(automations)) {
    errors.push(`loop ${id} has no SLA`);
  }
  return errors;
}

export function staleNamedMetrics(repoRoot, { now = Date.now() } = {}) {
  const ratchets = loadRegistry(repoRoot);
  return staleLiveMetrics(ratchets, repoRoot, now);
}

export function healPlan(stale) {
  const slo = new Set([
    'merges-per-hour-7d',
    'mq-failure-rate',
    'pr-check-time',
  ]);
  return stale.map(item => ({
    id: item.id,
    action: 're-run',
    workflow: slo.has(item.id) ? 'shipping-slo.yml' : null,
    reason: item.reason,
  }));
}
