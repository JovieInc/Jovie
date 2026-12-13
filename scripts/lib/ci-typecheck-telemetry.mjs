/**
 * CI web typecheck telemetry + hard ratchets (JOV-17155 / JOV-16988).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import {
  escapeAnnotationMessage,
  escapeAnnotationProperty,
} from './ci-fast-annotations.mjs';
import { parseWebTestTypecheckMetrics } from './web-test-typecheck-diagnostics.mjs';

export const CI_TYPECHECK_TELEMETRY_SCHEMA = 'jovie-ci-typecheck-telemetry/v1';
export const CI_TYPECHECK_RATCHET_PATH =
  '.github/ci-harness/ci-typecheck-ci-ratchet.json';
export const RUNNER_KILL_EXIT_CODES = Object.freeze([137, 143]);

const ROOT = resolve(import.meta.dirname, '../..');
const DEFAULT_RATCHET_PATH = resolve(ROOT, CI_TYPECHECK_RATCHET_PATH);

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
    /killed with SIG(TERM|KILL)/i.test(text)
  );
}

/**
 * @typedef {{
 *   marginFraction?: number,
 *   baseline?: Record<string, number>,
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
    ceilings[key] = Math.ceil(base * (1 + margin));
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
export function loadRatchetConfig(path = DEFAULT_RATCHET_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function captureTypecheck(id, output) {
  if (!['typecheck', 'web-tests-typecheck'].includes(id)) return {};
  const text = stripVTControlCharacters(String(output ?? ''));
  const peak = /ci-peak-kb=(\d+)/.exec(text);
  const diagnostics = {};
  for (const line of text.split('\n')) {
    const receipt = line.match(/^\[web-test-typecheck:diagnostics\] (.+)$/);
    if (receipt && id === 'web-tests-typecheck') {
      try {
        const { metrics } = JSON.parse(receipt[1]);
        if (metrics) Object.assign(diagnostics, metrics);
      } catch {
        continue;
      }
    } else if (id === 'typecheck') {
      const parsed = parseWebTestTypecheckMetrics(line);
      for (const key of ['instantiations', 'checkMs']) {
        if (parsed[key] != null)
          diagnostics[key] = (diagnostics[key] ?? 0) + parsed[key];
      }
    }
  }
  if (
    id === 'typecheck' &&
    /No tasks were executed|Tasks:\s+0 successful, 0 total/.test(text) &&
    diagnostics.instantiations == null
  ) {
    diagnostics.instantiations = 0;
    diagnostics.checkMs = 0;
  }
  return {
    typecheckTelemetry: {
      peakRssKb: peak ? Number(peak[1]) : null,
      diagnostics,
    },
  };
}

export function metricsFromLanes(lanesDoc) {
  const active = lanesDoc.lanes.filter(
    lane =>
      ['typecheck', 'web-tests-typecheck'].includes(lane.id) &&
      lane.status !== 'skipped'
  );
  const app = active.find(lane => lane.id === 'typecheck');
  const diagnostics =
    app?.typecheckTelemetry?.diagnostics ??
    active.find(lane => lane.id === 'web-tests-typecheck')?.typecheckTelemetry
      ?.diagnostics ??
    null;
  return {
    wallTimeMs: (app ?? active[0])?.durationMs ?? null,
    peakRssKb: (app ?? active[0])?.typecheckTelemetry?.peakRssKb ?? null,
    instantiations: diagnostics?.instantiations ?? null,
    checkMs:
      diagnostics?.checkMs ?? (diagnostics?.instantiations === 0 ? 0 : null),
    diagnostics,
  };
}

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
