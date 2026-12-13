#!/usr/bin/env node
/**
 * node scripts/cost-hotpath-guard.mjs [--check]   fail on a new metered-cost hazard
 * node scripts/cost-hotpath-guard.mjs --write     lower the ratchet to today's counts (never raises it)
 * node scripts/cost-hotpath-guard.mjs --bootstrap grandfather every current site (only while no ratchet exists)
 * node scripts/cost-hotpath-guard.mjs --report    print today's counts by rule (for the paydown job)
 *
 * The classic ways a deploy quietly runs up a usage bill, caught before merge. Every rule traces to
 * a real bill:
 *  - blob-list-head: `list()`/`head()` from @vercel/blob are metered per call; in a request or
 *    webhook path they scale with traffic (2026-11-08: Summer's per-webhook Blob writes and lists;
 *    2026-12-03: 2.8M Blob operations in one day).
 *  - blob-put-no-cache: a `put()` without `cacheControlMaxAge` keeps Vercel's short default, so
 *    reads miss the CDN and bill as Blob operations instead of cache hits.
 *  - interval-polling: `setInterval(` in a file that fetches, and a numeric `refetchInterval`, poll
 *    our own metered functions forever, whether anyone is looking or not (event-driven rule, Tim 2026-10-21).
 *  - force-dynamic: `dynamic = 'force-dynamic'` / `revalidate = 0` turns a cacheable page into a
 *    function invocation on every request.
 *  - workflow-prod-target: a CI workflow aimed at https://jov.ie loads production on every run
 *    (2026-11-21: ~25K production requests per release from the release browser battery).
 *  - image-version-clock: a clock-derived image cache-bust key re-bills one optimizer transform
 *    per render, because next/image forwards `?v=` as the source key
 *    (2026-12-08: /artists was force-dynamic and versioned every avatar per render).
 * Plus two hard invariants that never ratchet up: no Vercel cron runs more often than every
 * 30 minutes, total cron runs per day stay at or under the recorded ceiling, and next/image keeps a
 * cache TTL of at least one day.
 *
 * Grandfathered counts live in scripts/lib/cost-hotpath-guard.ratchet.json and only shrink. A
 * deliberate new site is a reviewed edit to that file in the same PR, with the reason in the PR body.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RATCHET_PATH = 'scripts/lib/cost-hotpath-guard.ratchet.json';
export const RATCHET_SCHEMA = 'jovie.cost-hotpath-guard-ratchet/v1';
export const CRON_MIN_INTERVAL_MINUTES = 30;
export const IMAGE_MIN_CACHE_TTL_SECONDS = 86_400;
export const VERCEL_CRON_FILES = ['apps/web/vercel.json', 'vercel.json'];
export const NEXT_CONFIG_FILES = [
  'apps/web/next.config.ts',
  'apps/web/next.config.mjs',
  'apps/web/next.config.js',
];

const SOURCE = /^(?:apps|packages)\/.+\.(?:ts|tsx|js|mjs|cjs|mts|cts)$/u;
const SKIPPED =
  /(?:^|\/)(?:node_modules|dist|build|\.next|fixtures|__tests__|__mocks__|tests?|e2e|evals?|scripts|__snapshots__|stories)\/|\.(?:test|spec|stories|gen|d)\.[a-z]+$/u;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/u;

const BLOB_IMPORT = /from\s*['"]@vercel\/blob['"]/u;
const BLOB_LIST_HEAD = /\b(?:list|head)\s*\(/gu;
const BLOB_PUT = /\bput\s*\(/gu;
const CACHE_MAX_AGE = /\bcacheControlMaxAge\b/gu;
const SET_INTERVAL = /\bsetInterval\s*\(/gu;
const REFETCH_INTERVAL =
  /\brefetchInterval\s*:\s*(?!\s)(?!false\b|undefined\b)/gu;
const FORCE_DYNAMIC =
  /export\s+const\s+(?:dynamic\s*=\s*['"]force-dynamic['"]|revalidate\s*=\s*0\b)/gu;
const IMAGE_URL_LAYER = /(?:^|\/)lib\/images\/[^/]+$/u;
const CLOCK = /\bDate\.now\s*\(|new\s+Date\s*\(\s*\)/gu;
const WORKFLOW_PROD_TARGET =
  /(?:base[-_]?url|--url|target[-_]?url|canary[-_]?target)[^\n]*https:\/\/(?:www\.)?jov\.ie\b/giu;

const count = (text, pattern) => (text.match(pattern) ?? []).length;
const codeOnly = text =>
  text
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/(^|[^:'"`])\/\/[^\n]*/gu, '$1');

/** Per-rule counts for one tracked file. Returns { rule: n } with zero entries dropped. */
export function rulesFor(file, text) {
  const out = {};
  const add = (rule, n) => {
    if (n > 0) out[rule] = n;
  };
  if (WORKFLOW.test(file)) {
    add(
      'workflow-prod-target',
      text
        .split('\n')
        .filter(l => !/^\s*#/u.test(l))
        .reduce((n, l) => n + count(l, WORKFLOW_PROD_TARGET), 0)
    );
    return out;
  }
  if (!SOURCE.test(file) || SKIPPED.test(file)) return out;
  const code = codeOnly(text);
  if (BLOB_IMPORT.test(code)) {
    add('blob-list-head', count(code, BLOB_LIST_HEAD));
    add(
      'blob-put-no-cache',
      Math.max(0, count(code, BLOB_PUT) - count(code, CACHE_MAX_AGE))
    );
  }
  // A timer only costs us when it calls a metered endpoint, so setInterval counts in files that fetch.
  const fetches = /\bfetch\s*\(|['"`]\/api\//u.test(code);
  add(
    'interval-polling',
    (fetches ? count(code, SET_INTERVAL) : 0) + count(code, REFETCH_INTERVAL)
  );
  add('force-dynamic', count(code, FORCE_DYNAMIC));
  // Image cache busting must key off content, never the clock: the `?v=` it sets is the
  // next/image source key, so a clock-derived version makes every render a fresh billed
  // optimizer transform (Vercel bills image optimization per source image).
  if (IMAGE_URL_LAYER.test(file))
    add('image-version-clock', count(code, CLOCK));
  return out;
}

/** { "rule|file": n } across every tracked file. */
export function scan(root, files) {
  const counts = {};
  for (const file of files) {
    if (!WORKFLOW.test(file) && !(SOURCE.test(file) && !SKIPPED.test(file)))
      continue;
    let text;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    for (const [rule, n] of Object.entries(rulesFor(file, text)))
      counts[`${rule}|${file}`] = n;
  }
  return counts;
}

/** Runs per day of one cron expression (minute x hour; day/month/weekday fields only thin it out). */
export function cronRunsPerDay(expr) {
  const [minute, hour] = String(expr).trim().split(/\s+/u);
  const expand = (field, size) => {
    const hits = new Set();
    for (const part of String(field ?? '').split(',')) {
      const [range, stepRaw] = part.split('/');
      const step = stepRaw ? Number(stepRaw) : 1;
      if (!(step > 0)) throw new Error(`invalid cron step in "${expr}"`);
      let lo = 0;
      let hi = size - 1;
      if (range !== '*') {
        const [a, b] = range.split('-').map(Number);
        if (!Number.isInteger(a)) throw new Error(`invalid cron "${expr}"`);
        lo = a;
        hi = Number.isInteger(b) ? b : stepRaw ? size - 1 : a;
      }
      for (let v = lo; v <= hi; v += step) hits.add(v);
    }
    return [...hits].sort((x, y) => x - y);
  };
  const minutes = expand(minute, 60);
  const hours = expand(hour, 24);
  return { runs: minutes.length * hours.length, minutes, hours };
}

/** Smallest gap in minutes between two runs of one cron over a day (wrapping midnight). */
export function cronMinGapMinutes(expr) {
  const { minutes, hours } = cronRunsPerDay(expr);
  const times = hours.flatMap(h => minutes.map(m => h * 60 + m));
  if (times.length < 2) return 24 * 60;
  let gap = times[0] + 24 * 60 - times.at(-1);
  for (let i = 1; i < times.length; i += 1)
    gap = Math.min(gap, times[i] - times[i - 1]);
  return gap;
}

/** Hard invariants: cron frequency, the cron ceiling and the image cache TTL. Returns problem strings. */
export function invariantProblems(root, ceiling) {
  const problems = [];
  let total = 0;
  for (const file of VERCEL_CRON_FILES) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    let crons;
    try {
      crons = JSON.parse(readFileSync(path, 'utf8')).crons ?? [];
    } catch {
      problems.push(`${file}: not valid JSON`);
      continue;
    }
    for (const c of crons) {
      try {
        total += cronRunsPerDay(c.schedule).runs;
        const gap = cronMinGapMinutes(c.schedule);
        if (gap < CRON_MIN_INTERVAL_MINUTES)
          problems.push(
            `${file}: cron ${c.path} runs every ${gap} min (minimum ${CRON_MIN_INTERVAL_MINUTES}); make it event-driven or slower`
          );
      } catch (error) {
        problems.push(`${file}: cron ${c.path}: ${error.message}`);
      }
    }
  }
  if (Number.isFinite(ceiling) && total > ceiling)
    problems.push(
      `Vercel crons run ${total} times a day, above the recorded ceiling of ${ceiling}; make the new work event-driven or retire a cron first`
    );
  for (const file of NEXT_CONFIG_FILES) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const m = readFileSync(path, 'utf8').match(
      /minimumCacheTTL\s*:\s*([\d_\s*]+)/u
    );
    if (!m) {
      problems.push(
        `${file}: images.minimumCacheTTL is missing; set it to at least ${IMAGE_MIN_CACHE_TTL_SECONDS}`
      );
      continue;
    }
    const ttl = m[1]
      .split('*')
      .map(x => Number(x.replace(/[_\s]/gu, '')))
      .reduce((a, b) => a * b, 1);
    if (!(ttl >= IMAGE_MIN_CACHE_TTL_SECONDS))
      problems.push(
        `${file}: images.minimumCacheTTL is ${ttl}s; keep it at or above ${IMAGE_MIN_CACHE_TTL_SECONDS}s so optimized images are not re-billed`
      );
  }
  return { problems, cronRunsPerDay: total };
}

export function violations(counts, ratchet) {
  return Object.entries(counts)
    .filter(([key, n]) => n > (ratchet[key] ?? 0))
    .map(([key, n]) => {
      const [rule, file] = key.split('|');
      return { rule, file, found: n, allowed: ratchet[key] ?? 0 };
    });
}

export function tighten(counts, ratchet) {
  const next = {};
  for (const [key, allowed] of Object.entries(ratchet)) {
    const n = counts[key] ?? 0;
    if (n > 0) next[key] = Math.min(allowed, n);
  }
  return Object.fromEntries(Object.entries(next).sort());
}

export function byRule(counts) {
  const out = {};
  for (const [key, n] of Object.entries(counts)) {
    const rule = key.split('|')[0];
    out[rule] = (out[rule] ?? 0) + n;
  }
  return Object.fromEntries(Object.entries(out).sort());
}

const ADVICE = {
  'blob-list-head':
    'Keep Blob list()/head() out of request, webhook and polling paths: store the metadata you need in the database or cache the result.',
  'blob-put-no-cache':
    'Pass cacheControlMaxAge to put() (immutable content: one year) so reads are CDN hits, not Blob operations.',
  'interval-polling':
    'Replace the interval with an event (webhook, queue, server-sent update) or stop it while the tab is hidden and back off.',
  'force-dynamic':
    'Cache the page (revalidate or tags) and move per-user parts to a client fetch or a dynamic hole.',
  'workflow-prod-target':
    'Run the check against the exact build in CI, not production; production gets only the budgeted smoke requests (JOV-16090).',
  'image-version-clock':
    'Derive the image `?v=` from the URL or a content version, never the clock: next/image forwards it as the optimizer source key, so a clock-derived version re-bills a transform on every render.',
};

function root() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  return top.status === 0 ? top.stdout.trim() : process.cwd();
}

function trackedFiles(cwd) {
  const out = spawnSync('git', ['ls-files', '-z'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  return out.stdout.split('\0').filter(Boolean);
}

export function main(argv = process.argv.slice(2), cwd = root()) {
  const path = join(cwd, RATCHET_PATH);
  const counts = scan(cwd, trackedFiles(cwd));
  const stored = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : null;
  const ceiling = stored?.cronRunsPerDayCeiling;
  const inv = invariantProblems(cwd, ceiling);
  const save = (entries, cronCeiling) =>
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          schema: RATCHET_SCHEMA,
          cronRunsPerDayCeiling: cronCeiling,
          totals: byRule(entries),
          entries,
        },
        null,
        2
      )}\n`
    );
  if (argv.includes('--report')) {
    console.log(
      JSON.stringify(
        {
          totals: byRule(counts),
          cronRunsPerDay: inv.cronRunsPerDay,
          counts,
        },
        null,
        2
      )
    );
    return 0;
  }
  if (argv.includes('--bootstrap')) {
    if (stored) {
      console.error(
        'cost-hotpath-guard: ratchet exists; use --write to tighten it'
      );
      return 1;
    }
    save(Object.fromEntries(Object.entries(counts).sort()), inv.cronRunsPerDay);
    return 0;
  }
  const ratchet = stored?.entries ?? {};
  if (argv.includes('--write')) {
    save(
      tighten(counts, ratchet),
      Math.min(ceiling ?? inv.cronRunsPerDay, inv.cronRunsPerDay)
    );
    return 0;
  }
  const bad = violations(counts, ratchet);
  if (bad.length || inv.problems.length) {
    console.error('cost-hotpath-guard: new metered-cost hazard:');
    for (const v of bad)
      console.error(
        `  [${v.rule}] ${v.file}: ${v.found} found, ${v.allowed} allowed. ${ADVICE[v.rule]}`
      );
    for (const p of inv.problems) console.error(`  ${p}`);
    console.error(
      `A deliberate exception is a reviewed edit to ${RATCHET_PATH} with the reason in the PR body.`
    );
    return 1;
  }
  const slack = Object.entries(ratchet).filter(
    ([k, n]) => (counts[k] ?? 0) < n
  ).length;
  if (slack)
    console.log(
      `cost-hotpath-guard: ok; ${slack} grandfathered site(s) can shrink (run --write)`
    );
  else console.log('cost-hotpath-guard: ok');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exit(main());
