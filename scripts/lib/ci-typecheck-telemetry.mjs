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
 * Lane-level budgets (wall time, peak RSS) describe the runner; compiler work
 * (instantiations, check time) is ratcheted per turbo package against a cold,
 * non-incremental baseline. A package rechecked from restored tsbuildinfo
 * reports a subset of its cold work, so it can only stay under its ceiling,
 * and the sum never depends on which packages `--affected` selected
 * (JOV-17499).
 *
 * @typedef {{ instantiations: number, checkMs: number }} PackageWork
 * @typedef {{
 *   marginFraction?: number,
 *   lanes?: Record<string, { wallTimeMs: number, peakRssKb: number }>,
 *   packages?: Record<string, PackageWork>,
 *   otherPackages?: PackageWork,
 * }} CiTypecheckRatchetConfig
 */

export const LANE_METRIC_KEYS = Object.freeze(['wallTimeMs', 'peakRssKb']);
export const PACKAGE_METRIC_KEYS = Object.freeze(['instantiations', 'checkMs']);
export const OTHER_PACKAGES_KEY = '(other packages)';
export const WEB_TESTS_PACKAGE_KEY = '@jovie/web#tests';

function ceilingsFor(source, keys, margin, label) {
  if (!source || typeof source !== 'object') {
    throw new Error(`ci-typecheck-ci-ratchet.json: missing ${label}`);
  }
  /** @type {Record<string, number>} */
  const ceilings = {};
  for (const key of keys) {
    const base = Number(source[key]);
    if (!Number.isFinite(base) || base <= 0) {
      throw new Error(`ci-typecheck-ci-ratchet.json: invalid ${label}.${key}`);
    }
    ceilings[key] = Math.ceil(base * (1 + margin));
  }
  return ceilings;
}

/** @param {unknown} config */
export function resolveCeilings(config) {
  /** @type {CiTypecheckRatchetConfig} */
  const cfg = /** @type {CiTypecheckRatchetConfig} */ (config);
  const margin = Number(cfg.marginFraction ?? 0.1);
  if (!Number.isFinite(margin) || margin < 0) {
    throw new Error('ci-typecheck-ci-ratchet.json: invalid marginFraction');
  }
  if (!cfg.lanes || typeof cfg.lanes !== 'object') {
    throw new Error('ci-typecheck-ci-ratchet.json: missing lanes');
  }
  if (!cfg.packages || typeof cfg.packages !== 'object') {
    throw new Error('ci-typecheck-ci-ratchet.json: missing packages');
  }
  /** @type {Record<string, Record<string, number>>} */
  const lanes = {};
  for (const [id, base] of Object.entries(cfg.lanes)) {
    lanes[id] = ceilingsFor(base, LANE_METRIC_KEYS, margin, `lanes.${id}`);
  }
  /** @type {Record<string, Record<string, number>>} */
  const packages = {};
  for (const [name, base] of Object.entries(cfg.packages)) {
    packages[name] = ceilingsFor(
      base,
      PACKAGE_METRIC_KEYS,
      margin,
      `packages.${name}`
    );
  }
  packages[OTHER_PACKAGES_KEY] = ceilingsFor(
    cfg.otherPackages,
    PACKAGE_METRIC_KEYS,
    margin,
    'otherPackages'
  );
  return { lanes, packages };
}

/**
 * Packages without their own baseline are summed against `otherPackages`.
 * @param {Record<string, Partial<PackageWork>>} packages
 * @param {Record<string, unknown>} configured
 */
export function groupPackageWork(packages, configured) {
  /** @type {Record<string, Partial<PackageWork>>} */
  const grouped = {};
  for (const [name, work] of Object.entries(packages ?? {})) {
    const key = Object.hasOwn(configured, name) ? name : OTHER_PACKAGES_KEY;
    const target = (grouped[key] ??= {});
    for (const metric of PACKAGE_METRIC_KEYS) {
      if (work[metric] != null && Number.isFinite(work[metric])) {
        target[metric] = (target[metric] ?? 0) + work[metric];
      }
    }
  }
  return grouped;
}

/**
 * @param {{ lane?: string | null, wallTimeMs?: number | null, peakRssKb?: number | null, packages?: Record<string, Partial<PackageWork>> | null }} metrics
 * @param {unknown} config
 */
export function evaluateCiTypecheckRatchet(metrics, config) {
  const resolved = resolveCeilings(config);
  const laneId = metrics.lane ?? 'typecheck';
  const laneCeilings = resolved.lanes[laneId] ?? null;
  const grouped = groupPackageWork(metrics.packages ?? {}, resolved.packages);
  /** @type {Record<string, number | Record<string, Record<string, number>>>} */
  const ceilings = { ...(laneCeilings ?? {}) };
  /** @type {{ key: string, value: number, ceiling: number }[]} */
  const breaches = [];
  let observed = 0;
  for (const key of LANE_METRIC_KEYS) {
    const value = metrics[key];
    if (value == null || !Number.isFinite(value)) continue;
    observed += 1;
    if (!laneCeilings) continue;
    if (value > laneCeilings[key]) {
      breaches.push({ key, value, ceiling: laneCeilings[key] });
    }
  }
  /** @type {Record<string, Record<string, number>>} */
  const packageCeilings = {};
  for (const [name, work] of Object.entries(grouped)) {
    const limits = resolved.packages[name];
    packageCeilings[name] = limits;
    for (const key of PACKAGE_METRIC_KEYS) {
      const value = work[key];
      if (value == null) continue;
      observed += 1;
      if (value > limits[key]) {
        breaches.push({ key: `${key}[${name}]`, value, ceiling: limits[key] });
      }
    }
  }
  ceilings.packages = packageCeilings;
  if (observed === 0) {
    return { ceilings, breaches: [], status: 'observe', reason: 'no-metrics' };
  }
  if (!laneCeilings) {
    return {
      ceilings,
      breaches,
      status: 'fail',
      reason: `no lane baseline for ${laneId}`,
    };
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

const TURBO_TASK_LINE = /^(\S+?):typecheck: ?(.*)$/;

/**
 * `turbo --log-prefix=task` tags every compiler line with its package, so
 * each tsc diagnostics block is attributed to the package that produced it.
 * @param {string} text
 */
export function parsePackageWork(text) {
  /** @type {Record<string, PackageWork>} */
  const packages = {};
  for (const line of text.split('\n')) {
    const task = TURBO_TASK_LINE.exec(line);
    const name = task ? task[1] : OTHER_PACKAGES_KEY;
    const parsed = parseWebTestTypecheckMetrics(task ? task[2] : line);
    if (parsed.instantiations == null && parsed.checkMs == null) continue;
    const work = (packages[name] ??= { instantiations: 0, checkMs: 0 });
    for (const key of PACKAGE_METRIC_KEYS) {
      if (parsed[key] != null) work[key] += parsed[key];
    }
  }
  return packages;
}

/**
 * Shell prefix that reports a compiler's peak memory in GNU time's format.
 * macOS time has no -f, so the compiler runs there without the measurement.
 */
export function compilerTimer(format, platform = process.platform) {
  if (platform === 'darwin') return '';
  const time = existsSync('/usr/bin/time') ? '/usr/bin/time' : 'time';
  return `${time} -f "${format}" /bin/sh -c 'exec "$@"' sh`;
}

export function captureTypecheck(id, output) {
  if (!['typecheck', 'web-tests-typecheck'].includes(id)) return {};
  const text = stripVTControlCharacters(String(output ?? ''));
  const peak = /ci-peak-kb=(\d+)/.exec(text);
  const diagnostics = {};
  /** @type {Record<string, PackageWork>} */
  let packages = {};
  if (id === 'web-tests-typecheck') {
    for (const line of text.split('\n')) {
      const receipt = line.match(/^\[web-test-typecheck:diagnostics\] (.+)$/);
      if (!receipt) continue;
      try {
        const { metrics } = JSON.parse(receipt[1]);
        if (metrics) Object.assign(diagnostics, metrics);
      } catch {
        continue;
      }
    }
    if (diagnostics.instantiations != null) {
      packages[WEB_TESTS_PACKAGE_KEY] = {
        instantiations: diagnostics.instantiations,
        checkMs: diagnostics.checkMs ?? 0,
      };
    }
  } else {
    packages = parsePackageWork(text);
    for (const work of Object.values(packages)) {
      for (const key of PACKAGE_METRIC_KEYS) {
        diagnostics[key] = (diagnostics[key] ?? 0) + work[key];
      }
    }
    if (
      /No tasks were executed|Tasks:\s+0 successful, 0 total/.test(text) &&
      diagnostics.instantiations == null
    ) {
      diagnostics.instantiations = 0;
      diagnostics.checkMs = 0;
    }
  }
  return {
    typecheckTelemetry: {
      peakRssKb: peak ? Number(peak[1]) : null,
      diagnostics,
      packages,
    },
  };
}

/** Lane whose compiler work the ratchet judges, or null when none ran. */
export function typecheckWorkLane(lanes) {
  const active = lanes.filter(lane => lane.status !== 'skipped');
  return (
    ['typecheck', 'web-tests-typecheck']
      .map(id => active.find(lane => lane.id === id))
      .find(lane => hasPackageWork(lane?.typecheckTelemetry)) ?? null
  );
}

/**
 * Replaces the instantiations of a timed lane with those of its one-checker
 * count (JOV-17914); check time stays the timed lane's. A package the count
 * missed is an error, never a fall back to the unrepeatable number.
 * @param {string} id
 * @param {ReturnType<typeof captureTypecheck>['typecheckTelemetry']} timed
 * @param {string} countOutput
 */
export function withWorkCount(id, timed, countOutput) {
  const counted = captureTypecheck(id, countOutput).typecheckTelemetry.packages;
  /** @type {Record<string, PackageWork>} */
  const packages = {};
  /** @type {string[]} */
  const missing = [];
  let instantiations = 0;
  for (const [name, work] of Object.entries(timed.packages)) {
    const count = counted[name]?.instantiations ?? 0;
    if (count === 0 && work.instantiations > 0) missing.push(name);
    packages[name] = { ...work, instantiations: count };
    instantiations += count;
  }
  return {
    missing,
    telemetry: {
      ...timed,
      packages,
      diagnostics: { ...timed.diagnostics, instantiations },
    },
  };
}

/**
 * Packages to time again alone: check time over the limit, work within it.
 * The timed run checks every package at once, so a package's check time also
 * holds what its neighbours took from the machine. On Dec 27 2026 the same
 * @jovie/ovie work took 3.6 to 5.9 s across merge groups, against 5.17 s.
 * @param {Record<string, Partial<PackageWork>>} packages
 * @param {unknown} config
 */
function packagesToTimeAlone(packages, config) {
  const { packages: limits } = resolveCeilings(config);
  return Object.entries(packages ?? {})
    .filter(
      ([name, work]) =>
        name !== OTHER_PACKAGES_KEY &&
        Object.hasOwn(limits, name) &&
        work.checkMs > limits[name].checkMs &&
        work.instantiations <= limits[name].instantiations
    )
    .map(([name]) => name);
}

/**
 * Judges a package on the faster of its two runs. The limit is unchanged, so
 * a package that got slower is over it both times.
 * @param {ReturnType<typeof captureTypecheck>['typecheckTelemetry']} timed
 * @param {string} name
 * @param {number} aloneMs
 */
function withTimeAlone(timed, name, aloneMs) {
  const besideMs = timed.packages[name].checkMs;
  const checkMs = Math.min(besideMs, aloneMs);
  return {
    ...timed,
    diagnostics: {
      ...timed.diagnostics,
      checkMs: timed.diagnostics.checkMs - besideMs + checkMs,
    },
    packages: {
      ...timed.packages,
      [name]: { ...timed.packages[name], checkMs, besideMs, aloneMs },
    },
  };
}

/**
 * Times each of those packages once more with nothing beside it. A run that
 * fails or reports nothing keeps the first time.
 * @param {{ id: string, status: string, typecheckTelemetry?: any }[]} lanes
 * @param {(command: string) => Promise<{ code: number, output: string }>} run
 */
export async function timeSlowPackagesAlone(
  lanes,
  run,
  config = loadRatchetConfig()
) {
  const lane = typecheckWorkLane(lanes);
  if (lane?.id !== 'typecheck' || lane.status !== 'success') return;
  for (const name of packagesToTimeAlone(
    lane.typecheckTelemetry.packages,
    config
  )) {
    const { code, output } = await run(
      `pnpm turbo typecheck --filter=${name} --only --force --log-prefix=task --output-logs=full -- --extendedDiagnostics`
    );
    const besideMs = lane.typecheckTelemetry.packages[name].checkMs;
    const aloneMs =
      code === 0
        ? captureTypecheck('typecheck', output).typecheckTelemetry.packages[
            name
          ]?.checkMs
        : null;
    console.log(
      `[ci-fast] ${name} check time: ${besideMs} ms beside the others, ${aloneMs || 'no'} ms alone`
    );
    if (!aloneMs) continue;
    lane.typecheckTelemetry = withTimeAlone(
      lane.typecheckTelemetry,
      name,
      aloneMs
    );
  }
}

function hasPackageWork(telemetry) {
  return (
    telemetry?.packages != null &&
    (Object.keys(telemetry.packages).length > 0 ||
      telemetry.diagnostics?.instantiations === 0)
  );
}

export function metricsFromLanes(lanesDoc) {
  const active = lanesDoc.lanes.filter(
    lane =>
      ['typecheck', 'web-tests-typecheck'].includes(lane.id) &&
      lane.status !== 'skipped'
  );
  const app = active.find(lane => lane.id === 'typecheck');
  const laneSource = app ?? active[0];
  const telemetry = typecheckWorkLane(active)?.typecheckTelemetry ?? null;
  const diagnostics = telemetry?.diagnostics ?? null;
  return {
    lane: laneSource?.id ?? null,
    wallTimeMs: laneSource?.durationMs ?? null,
    peakRssKb: laneSource?.typecheckTelemetry?.peakRssKb ?? null,
    instantiations: diagnostics?.instantiations ?? null,
    checkMs:
      diagnostics?.checkMs ?? (diagnostics?.instantiations === 0 ? 0 : null),
    packages: telemetry ? telemetry.packages : null,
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
