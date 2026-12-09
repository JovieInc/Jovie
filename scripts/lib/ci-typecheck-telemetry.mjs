/**
 * CI web typecheck telemetry + hard ratchets (JOV-17155 / JOV-16988).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  escapeAnnotationMessage,
  escapeAnnotationProperty,
} from './ci-fast-annotations.mjs';
import { parseWebTestTypecheckMetrics } from './web-test-typecheck-diagnostics.mjs';

export const CI_TYPECHECK_TELEMETRY_SCHEMA = 'jovie-ci-typecheck-telemetry/v1';
export const CI_TYPECHECK_RATCET_PATH =
  '.github/ci-harness/ci-typecheck-ci-ratchet.json';
export const RUNNER_KILL_EXIT_CODES = Object.freeze([137, 143]);

const ROOT = resolve(import.meta.dirname, '../..');
const DEFAULT_RATCET_PATH = resolve(ROOT, CI_TYPECHECK_RATCET_PATH);

export function isRunnerKillExitCode(code) {
  const numeric = Number(code);
  return RUNNER_KILL_EXIT_CODES.includes(numeric);
}

/** @param {string} output */
export function logIndicatesRunnerKill(output) {
  const text = String(output ?? '');
  return (
    /\bexit code (137|143)\b/i.test(text) ||
    /Process completed with exit code (137|143)/i.test(text) ||
    /runner has received a shutdown signal/i.test(text) ||
    /JavaScript heap out of memory/i.test(text) ||
    /killed with SIG(TERM|KILL|ABRT)/i.test(text)
  );
}

/**
 * @typedef {{
 *   marginFraction?: number,
 *   baseline?: Record<string, number>,
 *   ceilings?: Record<string, number>,
 * }} CiTypecheckRatchetConfig
 */

/** @param {unknown} config */
export function resolveCeilings(config) {
  /** @type {CiTypecheckRatchetConfig} */
  const cfg = /** @type {CiTypecheckRatchetConfig} */ (config);
  const margin = Number(cfg.marginFraction ?? 0.1);
  if (!Number.isFinite(margin) || margin < 0) {
    throw new Error('ci-typecheck-ci-ratchet.json: invalid marginFraction');
  }
  const baseline = cfg.baseline;
  if (!baseline || typeof baseline !== 'object') {
    throw new Error('ci-typecheck-ci-ratchet.json: missing baseline');
  }
  const keys = ['wallTimeMs', 'peakRssKb', 'instantiations', 'checkMs'];
  const ceilings = {};
  for (const key of keys) {
    const base = Number(baseline[key]);
    if (!Number.isFinite(base) || base <= 0) {
      throw new Error(`ci-typecheck-ci-ratchet.json: invalid baseline.${key}`);
    }
    const explicit = cfg.ceilings?.[key];
    ceilings[key] =
      explicit != null ? Number(explicit) : Math.ceil(base * (1 + margin));
  }
  return ceilings;
}

/**
 * @param {{ wallTimeMs?: number | null, peakRssKb?: number | null, instantiations?: number | null, checkMs?: number | null }} metrics
 * @param {unknown} config
 */
export function evaluateCiTypecheckRatchet(metrics, config) {
  const ceilings = resolveCeilings(config);
  const keys = Object.keys(ceilings);
  const observed = keys.filter(
    key => metrics[key] != null && Number.isFinite(metrics[key])
  );
  if (observed.length === 0) {
    return {
      ceilings,
      breaches: [],
      status: 'observe',
      reason: 'no-metrics',
    };
  }
  /** @type {{ key: string, value: number, ceiling: number }[]} */
  const breaches = [];
  for (const key of observed) {
    const value = metrics[key];
    const ceiling = ceilings[key];
    if (value > ceiling) breaches.push({ key, value, ceiling });
  }
  return {
    ceilings,
    breaches,
    status: breaches.length === 0 ? 'pass' : 'fail',
  };
}

/**
 * @param {string} trendPath
 * @param {Record<string, unknown>} entry
 * @param {number} [maxEntries]
 */
export function appendTrendEntry(trendPath, entry, maxEntries = 200) {
  const prior = existsSync(trendPath)
    ? readFileSync(trendPath, 'utf8')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
    : [];
  prior.push(JSON.stringify(entry));
  const trimmed = prior.slice(-maxEntries);
  mkdirSync(dirname(trendPath), { recursive: true });
  writeFileSync(trendPath, `${trimmed.join('\n')}\n`);
  return trimmed.length;
}

/** @param {string} [path] */
export function loadRatchetConfig(path = DEFAULT_RATCET_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @param {{ lanes?: { id: string, status: string, durationMs?: number, typecheckTelemetry?: { diagnostics?: Record<string, number>, peakRssKb?: number } }[], reused?: boolean }} lanesDoc */
export function metricsFromLanes(lanesDoc) {
  const typecheck = lanesDoc?.lanes?.find(item => item.id === 'typecheck');
  const webTests = lanesDoc?.lanes?.find(
    item => item.id === 'web-tests-typecheck'
  );
  const wallTimeMs =
    typecheck &&
    typecheck.status !== 'skipped' &&
    Number.isFinite(typecheck.durationMs)
      ? typecheck.durationMs
      : null;
  const diagnostics = webTests?.typecheckTelemetry?.diagnostics ?? null;
  const instantiations = diagnostics?.instantiations ?? null;
  const checkMs = diagnostics?.checkMs ?? null;
  const peakRssKb = webTests?.typecheckTelemetry?.peakRssKb ?? null;
  return {
    wallTimeMs,
    peakRssKb,
    instantiations,
    checkMs,
    diagnostics,
    memoryK: diagnostics?.memoryK ?? null,
  };
}

/**
 * @param {import('./typecheck-command.mjs').commandResult extends (...args: any) => Promise<infer R> ? R : never} measured
 * @param {{ wallTimeMs?: number | null }} [laneHints]
 */
export function metricsFromMeasurement(measured, laneHints = {}) {
  const diag = parseWebTestTypecheckMetrics(measured.output ?? '');
  const wallTimeMs =
    laneHints.wallTimeMs != null && Number.isFinite(laneHints.wallTimeMs)
      ? Number(laneHints.wallTimeMs)
      : Number.isFinite(measured.durationMs)
        ? measured.durationMs
        : (diag.totalMs ?? null);
  return {
    wallTimeMs,
    peakRssKb: measured.peakRssKb ?? null,
    instantiations: diag.instantiations ?? null,
    checkMs: diag.checkMs ?? null,
    diagnostics: diag,
  };
}

/**
 * @param {{ lanes?: { id: string, status: string, exitCode?: number | null, logExcerpt?: string, failureKind?: string }[] }} lanesDoc
 */
export function detectRunnerKillsInLanes(lanesDoc) {
  /** @type {{ laneId: string, exitCode?: number, excerpt?: string }[]} */
  const hits = [];
  for (const lane of lanesDoc?.lanes ?? []) {
    if (lane.failureKind === 'runner-kill') {
      hits.push({ laneId: lane.id, exitCode: lane.exitCode ?? undefined });
      continue;
    }
    if (lane.status !== 'failure') continue;
    const exitCode = lane.exitCode;
    const excerpt = lane.logExcerpt ?? '';
    if (isRunnerKillExitCode(exitCode) || logIndicatesRunnerKill(excerpt)) {
      hits.push({ laneId: lane.id, exitCode, excerpt });
    }
  }
  return hits;
}

/** @param {{ laneId: string, exitCode?: number }[]} hits */
export function annotateRunnerKillFailures(hits) {
  for (const hit of hits) {
    const code = hit.exitCode ?? '?';
    const title =
      Number(code) === 137
        ? 'CI runner OOM (exit 137)'
        : Number(code) === 143
          ? 'CI runner SIGTERM (exit 143)'
          : 'CI runner kill (OOM/SIGTERM)';
    console.error(
      `::error title=${escapeAnnotationProperty(title)}::${escapeAnnotationMessage(
        `Lane ${hit.laneId} ended with runner infrastructure exit ${code}. This is not a TypeScript verdict — retry or fix runner memory/overlap.`
      )}`
    );
  }
}
