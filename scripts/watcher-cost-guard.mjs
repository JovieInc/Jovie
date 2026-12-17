#!/usr/bin/env node
/**
 * node scripts/watcher-cost-guard.mjs  fail when a PR adds a polling watcher
 *                                      without a watcher card
 *
 * api-budget: github-actions-token 0/hr - reads the local Git diff and files only; zero API calls.
 *
 * Tim, 2026-12-13: models "ping a server every fucking five minutes all day
 * long"; lean on events, batching, debouncing, rate limits and circuit
 * breakers, and poll aggressively only "when and where it matters" and "if the
 * economics of it are handled". Rule: .claude/rules/watchers.md.
 *
 * A watcher is a sub-hourly clock (cron, FREQ=MINUTELY, OnCalendar, launchd
 * StartInterval) or a recurring timer that does I/O (setInterval, a
 * refetchInterval, a sleep loop, a Swift timer). A NEW one needs a watcher card
 * in a comment on the line or within the CARD_WINDOW lines above it:
 *
 *   // watcher: trigger=<event or why no event> calls/day=<worst case>
 *   //   cost=<$/day or "0: <why>"> stop=<end condition> breaker=<rule>
 *
 * New canon/automation-registry.jsonl entries with a sub-hourly clock carry the
 * same card as a `watcher` object.
 *
 * Ratchet (canon/ENGINEERING.md "Launch new checks as a ratchet"): only lines
 * added by the diff that do not already exist verbatim in the base version of
 * the file count, and only registry ids new to the diff, so moving or touching
 * an existing watcher never blocks. Existing watchers are paid down by one job,
 * not by whoever touches the file.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { diffBase } from './schedule-trigger-guard.mjs';

export const REGISTRY_PATH = 'canon/automation-registry.jsonl';
export const CARD_WINDOW = 15;
export const IO_WINDOW = 25;
/** Clocks at or above one hour are cheap enough to skip the card. */
export const HOUR_MS = 60 * 60 * 1000;
export const CARD_KEYS = [
  'trigger=',
  'calls/day=',
  'cost=',
  'stop=',
  'breaker=',
];

export const SCOPE =
  /^(?:apps|packages|workers|scripts|services|\.github|infra|ops)\/.*\.(?:[cm]?[jt]sx?|py|sh|swift|ya?ml|toml|plist)$/;
export const EXCLUDE =
  /(?:\.|\/)(?:test|spec|stories)\.[a-z]+$|__tests__\/|\/fixtures?\/|\/node_modules\/|\/patches\/|scripts\/watcher-cost-guard\.mjs$/;

/** A comment line (JS, shell, Python, YAML, Swift, XML) is never evidence. */
export function isCommentLine(line) {
  return /^\s*(?:\/\/|\/\*|\*|#|--|<!--)/.test(line);
}

// Cron with a minute field of *, */N or a list, and an hour field of * or */N:
// it fires more than once an hour.
const CRON =
  /(?:^|['"\s=:])((?:\*|\*\/\d+|\d+(?:,\d+)+)\s+(?:\*|\*\/\d+)\s+[\d*/,-]+\s+[\d*/,-]+\s+[\d*/,A-Za-z-]+)(?:['"\s]|$)/;
const MINUTELY =
  /FREQ=MINUTELY|OnCalendar\s*=?\s*\*:[\d/]+|OnUnitActiveSec\s*=\s*\d+\s*(?:s|m|min)\b/;
const START_INTERVAL = /<key>StartInterval<\/key>/;

const SET_INTERVAL = /\bsetInterval\s*\(/;
const REFETCH =
  /\b(?:refetchInterval|pollingInterval|pollInterval(?:Ms)?)\s*[:=]\s*([^,;}]+)/;
const SLEEP_LOOP =
  /\b(?:time\.sleep|asyncio\.sleep|Task\.sleep|sleep)\b\s*\(?\s*([\d_.*\s]+)?/;
const LOOP =
  /\b(?:while\s*\(|while\s+(?:true|True|:|\[)|until\b|for\s*\(\s*;\s*;|for\s+await\b|repeat\s*\{)/;
const SWIFT_TIMER =
  /Timer\.(?:scheduledTimer|publish)\s*\(\s*(?:withTimeInterval|every)\s*:\s*([\d_.]+)/;

/** I/O near a timer: network, database, model or process calls. */
export const IO =
  /\bfetch\s*\(|axios|octokit|\bgh\s+(?:api|run|pr)|api\.github\.com|\bcurl\b|\bhttps?:\/\/|https?\.(?:get|request)\(|\.query\s*\(|\bsql`|supabase|prisma|\bdb\.|drizzle|anthropic|openai|\binvoke\s*\(|URLSession|requests\.(?:get|post)|linear|sentry|stripe|redis|\.execute\s*\(|spawn(?:Sync)?\s*\(|execSync|subprocess/i;

/** Parse a literal duration in ms ("5 * 60 * 1000", "60_000"), else null. */
export function literalMs(text, unit = 'ms') {
  if (!text) return null;
  const expr = text.trim().replace(/_/g, '');
  if (!/^[\d.\s*]+$/.test(expr) || !/\d/.test(expr)) return null;
  const value = expr
    .split('*')
    .map(part => Number(part.trim()))
    .reduce((a, b) => a * b, 1);
  if (!Number.isFinite(value)) return null;
  if (unit === 's') return value * 1000;
  if (unit === 'ns') return value / 1e6;
  return value;
}

/** The setInterval delay argument, when it is the last literal argument. */
function setIntervalMs(line) {
  const match = line.match(/,\s*([\d_.\s*]+)\s*\)\s*(?:\.unref\(\))?\s*;?\s*$/);
  return match ? literalMs(match[1]) : null;
}

/**
 * Classify one added line. Returns null, or { kind, needsIo } for a watcher.
 * A timer whose literal interval is an hour or more is not a watcher.
 */
export function classifyLine(line, file) {
  if (isCommentLine(line)) return null;
  // A reference to a clock declared elsewhere (github.event.schedule == '...').
  if (/event\.schedule\s*[!=]=/.test(line)) return null;
  if (CRON.test(line)) return { kind: 'sub-hourly cron', needsIo: false };
  if (MINUTELY.test(line)) return { kind: 'sub-hourly clock', needsIo: false };
  if (START_INTERVAL.test(line))
    return { kind: 'launchd StartInterval', needsIo: false, plist: true };
  if (SET_INTERVAL.test(line)) {
    const ms = setIntervalMs(line);
    if (ms !== null && ms >= HOUR_MS) return null;
    return { kind: 'setInterval', needsIo: true };
  }
  const refetch = line.match(REFETCH);
  if (refetch && !/\bfalse\b|\bundefined\b/.test(refetch[1])) {
    const ms = literalMs(refetch[1]);
    if (ms !== null && ms >= HOUR_MS) return null;
    return { kind: 'polling interval', needsIo: false };
  }
  const swift = line.match(SWIFT_TIMER);
  if (swift) {
    const ms = literalMs(swift[1], 's');
    if (ms !== null && ms >= HOUR_MS) return null;
    return { kind: 'Swift timer', needsIo: true };
  }
  const sleep = line.match(SLEEP_LOOP);
  if (sleep && /\.(?:py|sh|swift|[cm]?[jt]sx?)$/.test(file)) {
    const unit = /Task\.sleep/.test(line)
      ? 'ns'
      : /\.(?:py|sh)$/.test(file)
        ? 's'
        : 'ms';
    const ms = literalMs(sleep[1], unit);
    if (ms !== null && ms >= HOUR_MS) return null;
    return { kind: 'sleep loop', needsIo: true, needsLoop: true };
  }
  return null;
}

/** True when the CARD_WINDOW lines above `index` (inclusive) hold a full card. */
export function hasCard(lines, index) {
  const window = lines
    .slice(Math.max(0, index - CARD_WINDOW), index + 1)
    .join('\n');
  if (!/watcher:/.test(window)) return false;
  const card = window.slice(window.lastIndexOf('watcher:'));
  return CARD_KEYS.every(key => card.includes(key));
}

function near(lines, index, pattern, radius) {
  return lines
    .slice(Math.max(0, index - radius), index + radius + 1)
    .some(line => !isCommentLine(line) && pattern.test(line));
}

/**
 * Pure evaluation for one file.
 * @param {{ file: string, headLines: string[], addedLineNumbers: number[], baseLines: Set<string> }} input
 * @returns {string[]}
 */
export function evaluateFile({ file, headLines, addedLineNumbers, baseLines }) {
  if (!SCOPE.test(file) || EXCLUDE.test(file)) return [];
  const errors = [];
  for (const lineNumber of addedLineNumbers) {
    const index = lineNumber - 1;
    const line = headLines[index];
    if (line === undefined) continue;
    if (baseLines.has(line.trim())) continue; // moved, not new
    const hit = classifyLine(line, file);
    if (!hit) continue;
    if (hit.plist) {
      const next = headLines[index + 1] ?? '';
      const seconds = Number(next.match(/<integer>(\d+)<\/integer>/)?.[1]);
      if (Number.isFinite(seconds) && seconds * 1000 >= HOUR_MS) continue;
    }
    if (hit.needsIo && !near(headLines, index, IO, IO_WINDOW)) continue;
    if (hit.needsLoop && !near(headLines, index, LOOP, 8)) continue;
    if (hasCard(headLines, index)) continue;
    errors.push(
      `${file}:${lineNumber}: adds a ${hit.kind} without a watcher card. Prefer an event (webhook, workflow_run, queue message, piggyback on a call already made); if a clock is still right, add a comment within ${CARD_WINDOW} lines above: "watcher: trigger=... calls/day=... cost=... stop=... breaker=..." (.claude/rules/watchers.md).`
    );
  }
  return errors;
}

const REGISTRY_CARD_KEYS = [
  'trigger',
  'callsPerDay',
  'costPerDay',
  'stop',
  'breaker',
];

/** True when a registry entry's clock fires more than once an hour. */
export function registrySubHourly(entry) {
  const schedule = String(entry?.trigger?.schedule ?? '');
  if (CRON.test(` ${schedule} `) || MINUTELY.test(schedule)) return true;
  const every = schedule.match(/every\s+(\d+)\s*(m|min|minutes?|s|sec)\b/i);
  if (every) return true;
  return /every minute|every lanes tick|\*:00\/\d+/i.test(schedule);
}

/**
 * New registry entries (ids absent at base) with a sub-hourly clock need a
 * `watcher` card object.
 * @param {{ headText: string, baseText: string }} input
 */
export function evaluateRegistry({ headText, baseText }) {
  const ids = text => {
    const out = new Map();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry?.id) out.set(entry.id, entry);
      } catch {
        // validated by scripts/lib/automation-registry.mjs
      }
    }
    return out;
  };
  const base = ids(baseText);
  const errors = [];
  for (const [id, entry] of ids(headText)) {
    if (base.has(id) || entry.status !== 'live') continue;
    if (!registrySubHourly(entry)) continue;
    const card = entry.watcher ?? {};
    const missing = REGISTRY_CARD_KEYS.filter(
      key => card[key] === undefined || card[key] === ''
    );
    if (missing.length) {
      errors.push(
        `${REGISTRY_PATH}: new entry ${id} runs more than once an hour but its watcher card lacks ${missing.join(', ')} (.claude/rules/watchers.md).`
      );
    }
  }
  return errors;
}

/** @param {string} root */
function git(root, ...args) {
  const run = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return run.status === 0 ? run.stdout : null;
}

/** Added line numbers (HEAD side) per file, from --unified=0 hunk headers. */
export function addedLineNumbers(patch) {
  const numbers = [];
  for (const match of patch.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm
  )) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    for (let i = 0; i < count; i += 1) numbers.push(start + i);
  }
  return numbers;
}

export function main(root = process.cwd(), env = process.env) {
  const base = diffBase(root, env);
  if (!base) {
    process.stdout.write(
      'watcher-cost-guard: no diff base (origin/main); skipping\n'
    );
    return 0;
  }
  const files = (
    git(root, 'diff', '--name-only', '--diff-filter=ACMR', `${base}..HEAD`) ??
    ''
  )
    .split('\n')
    .filter(Boolean);
  const errors = [];
  for (const file of files) {
    const headPath = join(root, file);
    if (!existsSync(headPath)) continue;
    const headText = readFileSync(headPath, 'utf8');
    const baseText = git(root, 'show', `${base}:${file}`) ?? '';
    if (file === REGISTRY_PATH) {
      errors.push(...evaluateRegistry({ headText, baseText }));
      continue;
    }
    const patch =
      git(root, 'diff', '--unified=0', `${base}..HEAD`, '--', file) ?? '';
    errors.push(
      ...evaluateFile({
        file,
        headLines: headText.split('\n'),
        addedLineNumbers: addedLineNumbers(patch),
        baseLines: new Set(
          baseText
            .split('\n')
            .map(line => line.trim())
            .filter(Boolean)
        ),
      })
    );
  }
  for (const error of errors)
    process.stderr.write(`watcher-cost-guard: ${error}\n`);
  process.stdout.write(
    `watcher-cost-guard: ${errors.length ? 'FAIL' : 'ok'} (${files.length} changed file(s))\n`
  );
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  process.exitCode = main(root);
}
