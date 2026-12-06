#!/usr/bin/env node
/**
 * Doppler ratchet (JOV-16777, docs/SECRETS.md).
 *
 * Tim, 2026-12-06: "doppler is maxed out. and lets find an alternative to
 * doppler too". Secrets now live in each platform's own store (Vercel env,
 * GitHub environment secrets, Cloudflare Worker secrets), written with
 * `pnpm secret:set`. This gate counts Doppler CLI calls (`doppler run`,
 * `doppler secrets`, `doppler setup`, `doppler configure`, `doppler login`)
 * per file in tracked workflows, scripts, hooks and configs. Docs and tests
 * are not counted.
 *
 * Counts live in scripts/invariants/doppler-ratchet.baseline.json and may only
 * go down. A new Doppler call, or a new file with one, fails. The paydown
 * moves the remaining call sites to native stores and the baseline reaches 0.
 *
 *   node scripts/invariants/doppler-ratchet.mjs           check
 *   node scripts/invariants/doppler-ratchet.mjs --write   shrink the ledger (never grows it)
 *   node scripts/invariants/doppler-ratchet.mjs --init    (re)create the ledger from today's tree
 *
 * Never raise the baseline to make a change pass: use `pnpm secret:set`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE_PATH = 'scripts/invariants/doppler-ratchet.baseline.json';

const SCANNED_EXT =
  /\.(ya?ml|sh|bash|zsh|mjs|cjs|js|ts|tsx|py|json|jsonc|toml|plist|example)$/u;
const EXCLUDED_PATHS = [
  /(^|\/)node_modules\//u,
  /(^|\/)__tests__\//u,
  /(^|\/)tests?\//u,
  /\.(test|spec)\.[cm]?[jt]sx?$/u,
  /(^|\/)test_[^/]*\.py$/u,
  /_test\.py$/u,
  /(^|\/)(generated|__generated__)\//u,
  /\.gen\.json$/u,
  /^scripts\/invariants\/doppler-ratchet\./u,
];
const CALL_RE =
  /\bdoppler\s+(?:run|secrets|setup|configure|login)\b(?![-\w])/gu;

export function isScanned(file) {
  return SCANNED_EXT.test(file) && !EXCLUDED_PATHS.some(re => re.test(file));
}

/** Doppler CLI calls in one file's text. */
export function countSource(text) {
  return (String(text).match(CALL_RE) ?? []).length;
}

/** { file: n } for the given files. */
export function scan(files, read) {
  const found = {};
  for (const file of files) {
    if (!isScanned(file)) continue;
    const text = read(file);
    if (!text || !/doppler/u.test(text)) continue;
    const n = countSource(text);
    if (n > 0) found[file] = n;
  }
  return found;
}

export function compare(found, baseline) {
  const violations = [];
  const shrinkable = [];
  const total = Object.values(found).reduce((a, b) => a + b, 0);
  if (total > baseline.total)
    violations.push(
      `${total} Doppler call(s), baseline allows ${baseline.total}. Put new secrets in their native store with pnpm secret:set (docs/SECRETS.md); never raise the baseline.`
    );
  for (const [file, n] of Object.entries(found)) {
    const allowed = baseline.files[file] ?? 0;
    if (n > allowed)
      violations.push(
        `${file} has ${n} Doppler call(s), baseline allows ${allowed}. Read the secret from its native store instead (docs/SECRETS.md).`
      );
  }
  for (const [file, allowed] of Object.entries(baseline.files)) {
    const now = found[file] ?? 0;
    if (now < allowed) shrinkable.push({ file, now, allowed });
  }
  return { violations, shrinkable, total };
}

export function shrink(found, baseline) {
  const files = {};
  for (const [file, allowed] of Object.entries(baseline.files)) {
    const now = found[file] ?? 0;
    if (now > 0) files[file] = Math.min(allowed, now);
  }
  const total = Object.values(files).reduce((a, b) => a + b, 0);
  return { ...baseline, total, files };
}

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    maxBuffer: 1 << 28,
  })
    .toString()
    .split('\0')
    .filter(Boolean);
}

function main() {
  const args = new Set(process.argv.slice(2));
  const read = p => {
    try {
      return readFileSync(resolve(ROOT, p), 'utf8');
    } catch {
      return '';
    }
  };
  const found = scan(trackedFiles(), read);
  const total = Object.values(found).reduce((a, b) => a + b, 0);
  if (args.has('--init')) {
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify(
        {
          schema: 'jovie-doppler-ratchet-baseline/v1',
          rule: 'Shrink-only count of Doppler CLI calls per file (JOV-16777). Never raise it: move the call to the native store (docs/SECRETS.md). When a count drops, run --write to lock the floor lower.',
          total,
          files: Object.fromEntries(Object.entries(found).sort()),
        },
        null,
        2
      )}\n`
    );
    console.log(`doppler-ratchet: baseline written (${total} calls)`);
    return;
  }
  const baseline = JSON.parse(
    readFileSync(resolve(ROOT, BASELINE_PATH), 'utf8')
  );
  if (args.has('--write')) {
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify(shrink(found, baseline), null, 2)}\n`
    );
    console.log('doppler-ratchet: baseline shrunk');
    return;
  }
  const { violations, shrinkable } = compare(found, baseline);
  for (const s of shrinkable)
    console.log(
      `doppler-ratchet: ${s.file} is down to ${s.now} from ${s.allowed}; run "node scripts/invariants/doppler-ratchet.mjs --write" to lock it in`
    );
  if (violations.length) {
    for (const v of violations) console.error(`doppler-ratchet: ${v}`);
    process.exit(1);
  }
  console.log(
    `doppler-ratchet: ${total} Doppler call(s) left, baseline ${baseline.total}`
  );
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
) {
  main();
}
