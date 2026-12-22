#!/usr/bin/env node
// Release and certify gates for `jovie link` (canon/RELEASE_LOOP.md).
//
// Runs the release-gate corpus through a real CLI binary against production,
// scores accuracy, reliability, p95 latency and bad-call rate, compares them
// with the gate in canon/release-loop.json and writes a receipt.
//
//   node scripts/release-gate.mjs --bin <path/to/cli.js> [--out receipt.json]
//   node scripts/release-gate.mjs --bin <cli.js> --ratchet   # after a launch
//
// Exit 0 = pass, 1 = fail, 2 = inconclusive (too many rate-limited calls).
// Positive corpus cases already have links, so a run writes nothing new.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { percentile } from '../../../scripts/lib/stats.mjs';

export { percentile };

const here = dirname(fileURLToPath(import.meta.url));
export const LOOP_PATH = resolve(here, '../../../canon/release-loop.json');
export const DEFAULT_GATE = 'cli-smart-link-release@1';

/** Exit codes the CLI documents for `link` (README). Anything else is a bad call. */
export const DOCUMENTED_EXITS = new Set([0, 3, 10, 11, 12, 13, 14, 15, 16, 17]);
const RATE_LIMITED_EXIT = 10;
/** Exits that mean the service could not answer (counted against reliability). */
const SERVICE_FAILURE_EXITS = new Set([13, 14, 16, 17]);
/** The CLI's own deadline per case (`JOVIE_TIMEOUT_MS`); it exits 17 past it. */
export const CLIENT_TIMEOUT_MS = 25_000;
/**
 * The gate kills a case only well after the client deadline, so a slow answer
 * is scored as the CLI's documented exit 17, never a race with this kill.
 */
export const KILL_AFTER_MS = CLIENT_TIMEOUT_MS + 15_000;

/** Parse one CLI invocation into an observation. Pure. */
export function observe({ status, stdout, ms }) {
  let json = null;
  try {
    json = stdout?.trim() ? JSON.parse(stdout.trim().split('\n')[0]) : null;
  } catch {
    json = null;
  }
  return { exit: status, ms, json };
}

/** Score a single case against its expectation. Pure. */
export function scoreCase(testCase, obs, groupCodes) {
  const { expect } = testCase;
  const base = { id: testCase.id, exit: obs.exit, ms: obs.ms };
  if (obs.exit === RATE_LIMITED_EXIT) {
    return { ...base, outcome: 'inconclusive', reason: 'rate limited' };
  }
  if (obs.exit === null || !DOCUMENTED_EXITS.has(obs.exit)) {
    return {
      ...base,
      outcome: 'wrong',
      reliable: false,
      reason:
        obs.exit === null
          ? `no exit within ${KILL_AFTER_MS / 1000}s: the CLI ignored its own deadline`
          : `undocumented exit ${obs.exit}`,
    };
  }
  const reliable = !SERVICE_FAILURE_EXITS.has(obs.exit);
  const status = obs.json?.status;
  const wrote =
    obs.exit === 0 && (status === 'created' || status === 'existing');

  if (expect.kind === 'reject') {
    if (wrote) {
      return {
        ...base,
        status,
        outcome: 'wrong_recording',
        reliable,
        reason: `wrote a link (${status}) for an input that must be rejected`,
      };
    }
    return expect.exitCodes.includes(obs.exit)
      ? { ...base, outcome: 'correct', reliable }
      : {
          ...base,
          outcome: 'wrong',
          reliable,
          reason: `exit ${obs.exit}, expected ${expect.exitCodes.join(' or ')}`,
        };
  }

  if (expect.kind === 'choice') {
    if (wrote) {
      return {
        ...base,
        status,
        outcome: 'wrong_recording',
        reliable,
        reason: 'linked an ambiguous name instead of offering a choice',
      };
    }
    return obs.exit === 3
      ? { ...base, outcome: 'correct', reliable }
      : {
          ...base,
          outcome: 'wrong',
          reliable,
          reason: `exit ${obs.exit}, expected 3`,
        };
  }

  // expect.kind === 'link'
  if (!wrote) {
    return {
      ...base,
      outcome: 'wrong',
      reliable,
      reason: `no link (exit ${obs.exit}, status ${status ?? 'none'})`,
    };
  }
  const code = obs.json.code;
  const providers = (obs.json.providers ?? []).map(p =>
    `${p.key} ${p.label}`.toLowerCase()
  );
  const result = {
    ...base,
    status,
    code,
    pageUrl: obs.json.pageUrl ?? null,
    title: obs.json.title ?? null,
    ...(expect.crossProvider
      ? {
          crossProvider: providers.some(p =>
            p.includes(expect.crossProvider.toLowerCase())
          ),
        }
      : {}),
  };
  if (
    expect.titleIncludes &&
    !String(obs.json.title ?? '').includes(expect.titleIncludes)
  ) {
    return {
      ...result,
      outcome: 'wrong_recording',
      reliable,
      reason: `wrong recording: title ${obs.json.title}`,
    };
  }
  if (
    expect.artistIncludes &&
    !String(obs.json.artist ?? '').includes(expect.artistIncludes)
  ) {
    return {
      ...result,
      outcome: 'wrong_recording',
      reliable,
      reason: `wrong recording: artist ${obs.json.artist}`,
    };
  }
  if (
    expect.pageUrlIncludes &&
    !String(obs.json.pageUrl ?? '').includes(expect.pageUrlIncludes)
  ) {
    return {
      ...result,
      outcome: 'duplicate',
      reliable,
      reason: `made ${obs.json.pageUrl} instead of returning the claimed page ${expect.pageUrlIncludes}`,
    };
  }
  if (expect.group) {
    const anchor = groupCodes.get(expect.group);
    if (anchor === undefined) groupCodes.set(expect.group, code);
    else if (anchor !== code) {
      return {
        ...result,
        outcome: 'duplicate',
        reliable,
        reason: `second link ${code} for a recording that already has ${anchor}`,
      };
    }
  }
  return { ...result, outcome: 'correct', reliable };
}

/** Aggregate case results into gate metrics. Pure. */
export function metrics(results) {
  const conclusive = results.filter(r => r.outcome !== 'inconclusive');
  const n = conclusive.length;
  const share = pred => (n ? conclusive.filter(pred).length / n : 0);
  const cross = conclusive.filter(r => typeof r.crossProvider === 'boolean');
  const wrongRecording = share(r => r.outcome === 'wrong_recording');
  const duplicate = share(r => r.outcome === 'duplicate');
  return {
    cases: results.length,
    conclusive: n,
    inconclusive: results.length - n,
    reliability: share(r => r.reliable !== false),
    accuracy: share(r => r.outcome === 'correct'),
    cross_provider: cross.length
      ? cross.filter(r => r.crossProvider).length / cross.length
      : null,
    wrong_recording_rate: wrongRecording,
    duplicate_rate: duplicate,
    bad_call_rate: wrongRecording + duplicate,
    p95_existing_ms: percentile(
      conclusive.filter(r => r.status === 'existing').map(r => r.ms),
      95
    ),
  };
}

/** Split a threshold key like `accuracy_min` into its metric and direction. */
function splitKey(key) {
  const m = /^(.*)_(min|max)$/.exec(key);
  if (!m) throw new Error(`threshold ${key} must end in _min or _max`);
  return { metric: m[1], dir: m[2] };
}

/** Compare metrics with a gate. Every `<metric>_min|_max` threshold applies. Pure. */
export function judge(gate, m) {
  if (
    m.conclusive < gate.min_conclusive_cases ||
    m.inconclusive / Math.max(1, m.cases) > gate.max_inconclusive_share
  ) {
    return {
      verdict: 'inconclusive',
      failures: [`${m.inconclusive} of ${m.cases} calls were rate limited`],
    };
  }
  const failures = [];
  for (const [key, limit] of Object.entries(gate.thresholds)) {
    const { metric, dir } = splitKey(key);
    const value = m[metric];
    const ok =
      value !== null &&
      value !== undefined &&
      (dir === 'min' ? value >= limit : value <= limit);
    if (!ok)
      failures.push(
        `${metric} ${show(metric, value)} ${dir === 'min' ? '<' : '>'} ${show(metric, limit)}`
      );
  }
  return { verdict: failures.length ? 'fail' : 'pass', failures };
}

/**
 * The ship call is binary: acceptable or not. Only a pass is acceptable; a fail
 * or an inconclusive run is not, and there is no partial credit. Pure.
 */
export function acceptable(decision) {
  return decision.verdict === 'pass';
}

/**
 * Ratchet: move every threshold toward the measured value less its margin,
 * only when that is stricter. Never loosens. Pure.
 */
export function ratchet(gate, m) {
  const margins = gate.ratchet.margin;
  const round = x => Math.round(x * 1000) / 1000;
  const next = {};
  for (const [key, limit] of Object.entries(gate.thresholds)) {
    const { metric, dir } = splitKey(key);
    const value = m[metric];
    if (value === null || value === undefined) {
      next[key] = limit;
    } else if (metric.endsWith('_ms')) {
      const factor = margins[`${metric}_factor`] ?? 1.2;
      next[key] = Math.round(
        dir === 'max'
          ? Math.min(limit, value * factor)
          : Math.max(limit, value / factor)
      );
    } else {
      const margin = margins[metric] ?? 0;
      next[key] = round(
        dir === 'min'
          ? Math.max(limit, value - margin)
          : Math.min(limit, value + margin)
      );
    }
  }
  return next;
}

const show = (metric, x) =>
  x === null || x === undefined
    ? 'n/a'
    : metric.endsWith('_ms')
      ? `${x}ms`
      : fmt(x);
const fmt = x => `${Math.round(x * 1000) / 10}%`;

function parseArgs(argv) {
  const args = { gate: DEFAULT_GATE };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--bin') args.bin = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--gate') args.gate = argv[++i];
    else if (a === '--corpus') args.corpus = argv[++i];
    else if (a === '--ratchet') args.ratchet = true;
  }
  return args;
}

function runCli(bin, input) {
  const started = process.hrtime.bigint();
  const res = spawnSync(process.execPath, [bin, 'link', input, '--json'], {
    encoding: 'utf8',
    timeout: KILL_AFTER_MS,
    env: {
      ...process.env,
      JOVIE_TIMEOUT_MS: String(CLIENT_TIMEOUT_MS),
      NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? '1',
    },
  });
  const ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
  return observe({ status: res.status, stdout: res.stdout, ms });
}

export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.bin) {
    console.error(
      'Usage: release-gate.mjs --bin <cli.js> [--gate id] [--corpus file] [--out receipt.json] [--ratchet]'
    );
    return 64;
  }
  const loop = JSON.parse(readFileSync(LOOP_PATH, 'utf8'));
  const gate = loop.gates[args.gate];
  if (!gate) {
    console.error(`Unknown gate ${args.gate}`);
    return 64;
  }
  const corpus = JSON.parse(
    readFileSync(
      args.corpus
        ? resolve(args.corpus)
        : resolve(here, '../../..', gate.corpus),
      'utf8'
    )
  );
  const groupCodes = new Map();
  const results = corpus.cases.map(c =>
    scoreCase(c, runCli(args.bin, c.input), groupCodes)
  );
  const m = metrics(results);
  const decision = judge(gate, m);
  const receipt = {
    gate: args.gate,
    at: new Date().toISOString(),
    bin: args.bin,
    metrics: m,
    thresholds: gate.thresholds,
    ...decision,
    results,
  };
  if (args.ratchet && acceptable(decision)) {
    gate.thresholds = ratchet(gate, m);
    gate.history.push({
      at: receipt.at,
      metrics: m,
      thresholds: gate.thresholds,
    });
    writeFileSync(LOOP_PATH, `${JSON.stringify(loop, null, 2)}\n`);
    receipt.ratcheted = gate.thresholds;
  }
  const text = `${JSON.stringify(receipt, null, 2)}\n`;
  if (args.out) writeFileSync(args.out, text);
  process.stdout.write(text);
  const summary = [
    'reliability',
    'accuracy',
    'cross_provider',
    'wrong_recording_rate',
    'duplicate_rate',
    'p95_existing_ms',
  ]
    .map(k => `${k} ${show(k, m[k])}`)
    .join(', ');
  console.error(`${args.gate}: ${decision.verdict.toUpperCase()} ${summary}`);
  for (const f of decision.failures) console.error(`  - ${f}`);
  return decision.verdict === 'pass' ? 0 : decision.verdict === 'fail' ? 1 : 2;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
