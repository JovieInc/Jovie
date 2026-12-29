#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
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
// Hosted probes must never invoke the create-capable link command.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { percentile } from '../../../scripts/lib/stats.mjs';

export { percentile };

const here = dirname(fileURLToPath(import.meta.url));
export const LOOP_PATH = resolve(here, '../../../canon/release-loop.json');
export const DEFAULT_GATE = 'cli-smart-link-release@1';

export const DOCUMENTED_EXITS = new Set([
  0, 1, 2, 3, 10, 11, 12, 13, 14, 15, 16, 17,
]);

export function observe({ status, stdout, ms }) {
  let json = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    /* Missing or multiple replies fail closed. */
  }
  return { exit: status, ms, json };
}

// A candidate must be usable as the next track input. Never trust a label.
function providerOf(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username || url.password)
    return null;
  const { hostname, pathname } = url;
  if (
    hostname === 'open.spotify.com' &&
    /^\/(?:intl-[a-z]{2}\/)?track\/[A-Za-z0-9]{22}\/?$/.test(pathname)
  )
    return 'spotify';
  if (
    /^(www\.)?deezer\.com$/.test(hostname) &&
    /^\/(?:[a-z]{2}\/)?track\/\d+\/?$/.test(pathname)
  )
    return 'deezer';
  if (
    hostname === 'music.apple.com' &&
    (/^\/[a-z]{2}\/song\/(?:[^/]+\/)?\d+\/?$/.test(pathname) ||
      (/^\/[a-z]{2}\/album\/(?:[^/]+\/)?\d+\/?$/.test(pathname) &&
        /^\d+$/.test(url.searchParams.getAll('i').join(','))))
  )
    return 'apple_music';
  return null;
}

const present = value => typeof value === 'string' && value.trim().length > 0;
const usable = c =>
  present(c?.title ?? c?.name) &&
  present(c?.artist) &&
  providerOf(c?.url) !== null;

export function scoreCase({ id, expect }, { exit, ms, json }) {
  const status = json?.status;
  const error = json?.error?.apiCode ?? json?.error?.code;
  const base = {
    id,
    exit,
    ms,
    status,
    ...(expect.crossProvider ? { crossProvider: false } : {}),
  };
  const fail = (reason, outcome = 'wrong', reliable = false) => ({
    ...base,
    outcome,
    reliable,
    reason,
  });
  const pass = { ...base, outcome: 'correct', reliable: true };
  const linked =
    status === 'created' ||
    status === 'existing' ||
    ['pageUrl', 'shortUrl', 'claimUrl', 'code'].some(k => json?.[k] != null);
  if (linked && expect.kind !== 'link')
    return fail('unexpected link', 'wrong_recording');
  if (exit === 10 || (exit === 1 && error === 'RATE_LIMITED'))
    return { ...base, outcome: 'inconclusive', reason: 'rate limited' };
  if (!DOCUMENTED_EXITS.has(exit) || !json)
    return fail('missing or invalid response');
  if (expect.kind === 'reject') {
    return exit === expect.exit &&
      error === expect.error &&
      !status &&
      !json.candidates &&
      !json.links
      ? pass
      : fail('expected explicit rejection');
  }
  if (json.error || ![0, 3].includes(exit))
    return fail(error ?? 'command failed');
  const track =
    exit === 0 &&
    json.kind === 'track' &&
    Array.isArray(json.links) &&
    Array.isArray(json.candidates);
  if (expect.kind === 'choice') {
    const choice =
      (track && status === 'ambiguous' && json.links.length === 0) ||
      (exit === 3 && status === 'needs_choice' && !json.links);
    return choice &&
      Array.isArray(json.candidates) &&
      json.candidates.length &&
      json.candidates.every(usable)
      ? pass
      : fail(
          'expected usable choices without a link',
          status === 'resolved' ? 'wrong_recording' : 'wrong'
        );
  }
  if (expect.kind === 'unknown') {
    return track &&
      status === 'no_match' &&
      !json.links.length &&
      !json.candidates.length
      ? pass
      : fail(
          'expected no match',
          status === 'resolved' ? 'wrong_recording' : 'wrong'
        );
  }
  // Only isolated reuse fixtures can supply an independently pinned link.
  const reuse = expect.kind === 'link';
  if (reuse) {
    if (
      exit !== 0 ||
      status !== 'existing' ||
      !present(expect.pageUrl) ||
      expect.pageUrl !== json.pageUrl ||
      typeof expect.code !== 'string' ||
      expect.code !== json.code
    )
      return fail('unexpected link identity', 'duplicate');
  } else if (
    expect.kind !== 'track' ||
    !track ||
    status !== 'resolved' ||
    json.candidates.length
  ) {
    return fail('expected a resolved track');
  }
  if (
    !present(expect.title) ||
    !present(expect.artist) ||
    json.title !== expect.title ||
    json.artist !== expect.artist ||
    (expect.isrc !== undefined && json.isrc !== expect.isrc)
  ) {
    return fail('wrong title, artist or edition', 'wrong_recording', true);
  }
  const links = reuse ? json.providers : json.links;
  const valid = Array.isArray(links)
    ? links.filter(
        l =>
          present(l?.url) &&
          providerOf(l.url) === (reuse ? l.key : l.provider) &&
          providerOf(l.url) !== null
      )
    : [];
  if (!valid.length || (expect.url && !valid.some(l => l.url === expect.url)))
    return fail('missing recording URL', 'wrong_recording');
  if (expect.crossProvider)
    pass.crossProvider = valid.some(
      l => providerOf(l.url) === expect.crossProvider
    );
  return { ...pass, title: json.title, artist: json.artist, isrc: json.isrc };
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
    p95_resolution_ms: percentile(
      conclusive.filter(r => r.status === 'resolved').map(r => r.ms),
      95
    ),
    p95_existing_ms: percentile(
      conclusive
        .filter(r => r.status === 'existing' && r.outcome === 'correct')
        .map(r => r.ms),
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

export function readArgs(input) {
  if (!input.trim() || input.startsWith('-'))
    throw new Error('Unsafe corpus input');
  const pair = /^(.+?) - (.+)$/.exec(input);
  if (pair)
    return [
      'music',
      'resolve',
      pair[2],
      '--kind',
      'track',
      '--artist',
      pair[1],
      '--json',
    ];
  const infer =
    /^https:\/\/(?:open\.spotify\.com|music\.apple\.com|(?:www\.)?deezer\.com)\//i.test(
      input
    );
  return [
    'music',
    'resolve',
    input,
    ...(infer ? [] : ['--kind', 'track']),
    '--json',
  ];
}

export function runCli(bin, input) {
  const started = process.hrtime.bigint();
  const res = spawnSync(process.execPath, [bin, ...readArgs(input)], {
    encoding: 'utf8',
    timeout: 40_000,
    killSignal: 'SIGKILL',
    env: {
      ...process.env,
      JOVIE_TIMEOUT_MS: '25000',
      NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? '1',
    },
  });
  const ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
  return observe({ status: res.status, stdout: res.stdout, ms });
}

async function servedBuild() {
  try {
    const res = await fetch('https://jov.ie/api/health/build-info', {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    const sha = (await res.json()).commitSha;
    return res.ok && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}
const digest = data => createHash('sha256').update(data).digest('hex');

export async function main(argv = process.argv.slice(2)) {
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

  const version = spawnSync(
    process.execPath,
    [args.bin, '--version', '--json'],
    { encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' }
  );
  const dir = dirname(resolve(args.bin));
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(f => f.isFile() && f.name.endsWith('.js'))
    .map(f => f.name)
    .sort();
  const before = await servedBuild();
  if (corpus.cases.some(c => c.expect.kind === 'link'))
    throw new Error('Hosted probes cannot certify reuse');
  const results = corpus.cases.map(c =>
    scoreCase(c, runCli(args.bin, c.input))
  );
  const after = await servedBuild();
  const m = metrics(results);
  const decision = judge(gate, m);
  if (!before || before !== after) {
    decision.verdict = 'inconclusive';
    decision.failures.push('served build unknown or changed');
  }
  const receipt = {
    gate: args.gate,
    at: new Date().toISOString(),
    bin: args.bin,
    mode: 'read-only',
    revisions: {
      servedBefore: before,
      servedAfter: after,
      cliVersion: observe(version).json?.version ?? null,
      cliSha256: digest(
        JSON.stringify([
          digest(readFileSync(args.bin)),
          ...files.map(name => [
            name,
            digest(readFileSync(resolve(dir, name))),
          ]),
        ])
      ),
      scorerSha256: digest(readFileSync(fileURLToPath(import.meta.url))),
      corpusSha256: digest(JSON.stringify(corpus)),
    },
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
    'p95_resolution_ms',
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
  process.exitCode = await main();
}
