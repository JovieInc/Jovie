#!/usr/bin/env node
/**
 * Heartbeat and freshness SLAs for factory metrics, loops, routines,
 * Project threads, and queues (CAMT-90).
 *
 * Loops and routines reuse canon/automation-registry.jsonl maxStalenessMinutes.
 * Named metrics reuse slaMinutes on .github/factory/ratchets.json.
 * Project threads and queues are declared in .github/factory/heartbeat-slas.json.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadRegistry as loadAutomationRegistry } from './automation-registry.mjs';
import {
  loadRegistry as loadRatchetRegistry,
  staleLiveMetrics,
  validateRegistry as validateRatchetRegistry,
} from './factory-ratchet-registry.mjs';

export const SLA_SCHEMA = 'jovie.factory-heartbeat-slas/v1';
export const SLA_PATH = '.github/factory/heartbeat-slas.json';

export const REQUIRED_SUBJECTS = Object.freeze([
  'project-thread',
  'merge-queue',
]);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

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

export function checkHeartbeatSla(repoRoot, { now = Date.now() } = {}) {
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
    ratchets = loadRatchetRegistry(repoRoot);
  } catch (error) {
    errors.push(`ratchet registry unreadable: ${error.message}`);
    ratchets = { entries: [] };
  }
  errors.push(
    ...validateRatchetRegistry(ratchets).map(msg => `ratchets: ${msg}`)
  );
  for (const id of metricsMissingSla(ratchets)) {
    errors.push(`metric ${id} has no SLA`);
  }
  for (const stale of staleLiveMetrics(ratchets, repoRoot, now)) {
    errors.push(`stale metric ${stale.id}: ${stale.reason}`);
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
  const ratchets = loadRatchetRegistry(repoRoot);
  return staleLiveMetrics(ratchets, repoRoot, now);
}

export function healPlan(stale) {
  return stale.map(item => {
    if (
      item.id === 'merges-per-hour-7d' ||
      item.id === 'mq-failure-rate' ||
      item.id === 'pr-check-time'
    ) {
      return {
        id: item.id,
        action: 're-run',
        workflow: 'shipping-slo.yml',
        reason: item.reason,
      };
    }
    return {
      id: item.id,
      action: 're-run',
      workflow: null,
      reason: item.reason,
    };
  });
}
