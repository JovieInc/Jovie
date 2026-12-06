/**
 * Surface-literal scan: the registered-copy rules (packages/copy/rules.ts, the
 * list the copy gate and canon/VOICE.md use) applied to every string literal
 * and JSX text run in page and component files, not only registered copy
 * modules. Hand-written em dashes, stock AI phrases and offer/trial/no-card
 * claims in a page used to pass every check.
 *
 * Existing findings are baselined per file and rule in
 * surface-literals.baseline.json and may only shrink. Fix the copy, then run
 * with --write to lower the baseline.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractFileCopy,
  JSX_SURFACE,
  surfaceRegisterFor,
} from '../../packages/copy/extract.ts';
import { lintCopy } from '../../packages/copy/lint.ts';
import { HAND_WRITTEN_OFFER_CLAIM } from '../../packages/copy/offer-claim.ts';
import { COPY_RULES } from '../../packages/copy/rules.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '../..');
const BASELINE_REL = 'scripts/anti-slop/surface-literals.baseline.json';
export const BASELINE_PATH = join(REPO_ROOT, BASELINE_REL);
// New-copy rules are enforced by the changed-line copy gate and copy judge.
const newCopyRules = COPY_RULES.filter(rule => rule.newCopyOnly).map(
  rule => rule.id
);
const SKIP_DIRS = new Set(['node_modules', '.next', 'coverage', 'dist']);

/** Repo-relative page and component files under apps/web, found on disk. */
function surfaceFiles(root) {
  const out = [];
  const walk = rel => {
    let entries;
    try {
      entries = readdirSync(join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const next = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(next);
      } else if (JSX_SURFACE.test(next)) out.push(next);
    }
  };
  walk('apps/web/app');
  walk('apps/web/components');
  return out;
}

/** Findings in one file, as { rule, line, match } rows. */
export function findingsFor(file, source) {
  const register = surfaceRegisterFor(file);
  if (!register) return [];
  const rows = [];
  for (const { lines, text } of extractFileCopy(source, file)) {
    const claim = text.match(HAND_WRITTEN_OFFER_CLAIM.pattern);
    if (claim)
      rows.push({
        rule: HAND_WRITTEN_OFFER_CLAIM.id,
        line: lines[0],
        match: claim[0],
      });
    for (const f of lintCopy(text, { register, allow: newCopyRules }).blocking)
      rows.push({ rule: f.rule, line: lines[0], match: f.match });
  }
  return rows;
}

export function scan(root = REPO_ROOT, files) {
  const list = files ?? surfaceFiles(root);
  const counts = {};
  const rows = {};
  for (const file of list) {
    if (!surfaceRegisterFor(file)) continue;
    let source;
    try {
      source = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    for (const row of findingsFor(file, source)) {
      const key = `${file}|${row.rule}`;
      counts[key] = (counts[key] ?? 0) + 1;
      (rows[key] ??= []).push(row);
    }
  }
  return { counts, rows };
}

export function compare(counts, baseline) {
  return Object.entries(counts)
    .filter(([key, n]) => n > (baseline[key] ?? 0))
    .map(([key, n]) => ({ key, now: n, allowed: baseline[key] ?? 0 }));
}

export function loadBaseline(path = BASELINE_PATH) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

/** Error lines for validate(): findings above the baseline. */
export function surfaceLiteralErrors(root = REPO_ROOT, options = {}) {
  const { counts, rows } = scan(root, options.files);
  const baseline = loadBaseline(
    options.baselinePath ?? join(root, BASELINE_REL)
  );
  return compare(counts, baseline).map(({ key, now, allowed }) => {
    const detail = rows[key]
      .map(row => `line ${row.line} "${row.match}"`)
      .join(', ');
    return `surface-literals ${key}: ${now} finding(s) (baseline ${allowed}): ${detail}. Rewrite the copy per canon/VOICE.md; claims render from lib/billing/offer.`;
  });
}

export function main(argv, { root = REPO_ROOT } = {}) {
  const { counts } = scan(root);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (argv.includes('--write')) {
    const old = loadBaseline();
    // Shrink only: a key may never be added or raised by --write.
    const next = {};
    for (const [key, n] of Object.entries(counts))
      if (key in old || !existsSync(BASELINE_PATH) || argv.includes('--init'))
        next[key] = Math.min(n, old[key] ?? n);
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(Object.fromEntries(Object.entries(next).sort()), null, 2)}\n`
    );
    process.stdout.write(
      `surface-literals: baseline written (${total} findings in ${Object.keys(next).length} file/rule keys)\n`
    );
    return 0;
  }
  const errors = surfaceLiteralErrors(root);
  for (const e of errors) process.stderr.write(`${e}\n`);
  process.stdout.write(
    `surface-literals: ${total} findings (baseline ${Object.values(loadBaseline()).reduce((a, b) => a + b, 0)})\n`
  );
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
