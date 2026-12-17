#!/usr/bin/env node
// Combine safety of every checked-in baseline, declared where the baseline is
// read rather than in one shared registry file.
//
// A merge group runs two green PRs together. A baseline whose check fails on
// a shrink (exact match) or on a stale entry turns that combined head red even
// though each PR passed alone. So every tracked baseline must say what happens
// to it when two PRs combine, and the code that reads it says so on one line:
//
//   // @queue-drift-baseline {"baseline":"<path>","semantic":"combine-safe"}
//
// The line lives in the checker or test that reads the baseline (`#` works
// too, for Python, shell and workflow YAML), so a PR that adds a baseline
// declares it in a file it already edits and no two PRs edit the same line.
// The registry is derived from these lines on every run; there is no central
// list to keep by hand.
//
// Semantics:
//   shrink-only   growth fails, a shrink passes (scripts/lib/shrink-only-baseline.mjs).
//                 Needs "id" and "check"; "tighten" (optional) only lowers
//                 entries and is run by scripts/baselines-tighten.mjs.
//   combine-safe  the checker fails growth and passes a shrink, or keeps one
//                 entry per file; it has its own update command.
//   exact-match   can fail a combined head. Needs "reason": "Not migrated: ...".
//   unreviewed    not yet audited for combine safety.
//
//   node scripts/lib/queue-drift-guards.mjs --check   fail on any gap
//   node scripts/lib/queue-drift-guards.mjs --list    print the derived registry
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARKER = '@queue-drift-baseline';
const SEMANTICS = Object.freeze([
  'shrink-only',
  'combine-safe',
  'exact-match',
  'unreviewed',
]);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const KEYS = new Set([
  'baseline',
  'semantic',
  'id',
  'check',
  'tighten',
  'reason',
]);
// A comment line that starts with the marker; a mention mid-sentence or in a
// string literal is not a declaration.
const DECLARATION = new RegExp(
  `^\\s*(?://|#|\\*)\\s*${MARKER} (\\{.*\\})\\s*$`
);

/** A tracked path that is a checked-in baseline (`*.baseline/` dirs count). */
function isBaselinePath(file) {
  return (
    /baseline[^/]*\.json$|\.baseline\//i.test(file) &&
    // Vendored skill fixtures and dated evidence snapshots are not gates.
    !file.startsWith('.agents/') &&
    !file.startsWith('docs/operations/evidence/')
  );
}

/** Tracked baseline files; a `*.baseline/` directory counts once. */
export function trackedBaselines(files) {
  return [
    ...new Set(
      files
        .filter(isBaselinePath)
        .map(file => file.replace(/(\.baseline)\/.*$/i, '$1/'))
    ),
  ].sort();
}

/**
 * Declarations in `git grep -z -n` output (`file\0line\0text` rows).
 * @returns {{ declarations: object[], problems: string[] }}
 */
export function parseDeclarations(grepOutput) {
  const declarations = [];
  const problems = [];
  for (const row of grepOutput.split('\n')) {
    if (!row) continue;
    const [file, line, text = ''] = row.split('\0');
    const match = DECLARATION.exec(text);
    if (!match) continue;
    const where = `${file}:${line}`;
    let value;
    try {
      value = JSON.parse(match[1]);
    } catch (error) {
      problems.push(
        `${where}: ${MARKER} is not one line of JSON (${error.message})`
      );
      continue;
    }
    declarations.push({ ...value, declaredIn: file, line: Number(line) });
  }
  return { declarations, problems };
}

/** Every declaration in tracked files under `root` (markdown is prose). */
export function readDeclarations(root = ROOT) {
  let output = '';
  try {
    output = execFileSync(
      'git',
      [
        'grep',
        '-z',
        '-n',
        '-I',
        '-F',
        '-e',
        `${MARKER} {`,
        '--',
        '.',
        ':!*.md',
      ],
      { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }
    );
  } catch (error) {
    // git grep exits 1 when nothing matches; anything else is a real failure.
    if (error.status !== 1) throw error;
  }
  return parseDeclarations(output);
}

function listTrackedFiles(root = ROOT) {
  return execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter(Boolean);
}

const baseName = path => path.replace(/\/$/, '').split('/').pop();

/** Problems with one declaration on its own. */
function declarationProblems(decl) {
  const where = `${decl.declaredIn}:${decl.line}`;
  const out = [];
  for (const key of Object.keys(decl)) {
    if (!KEYS.has(key) && key !== 'declaredIn' && key !== 'line')
      out.push(`${where}: unknown key "${key}"`);
  }
  if (typeof decl.baseline !== 'string' || !isBaselinePath(decl.baseline))
    out.push(`${where}: "baseline" must be a tracked baseline path`);
  if (!SEMANTICS.includes(decl.semantic))
    out.push(`${where}: "semantic" must be one of ${SEMANTICS.join(', ')}`);
  if (decl.semantic === 'shrink-only') {
    if (!/^[a-z0-9-]+$/.test(decl.id ?? ''))
      out.push(`${where}: a shrink-only baseline needs a kebab-case "id"`);
    if (typeof decl.check !== 'string' || decl.check.trim().length < 10)
      out.push(`${where}: a shrink-only baseline needs its "check" command`);
    if (decl.tighten !== undefined) {
      // Blanket rewrites adopt growth; they must never be the tighten path.
      if (/--update|--write-baseline|UPDATE_[A-Z_]*BASELINE/.test(decl.tighten))
        out.push(`${where}: "tighten" must not be a baseline rewrite`);
      if (!/--tighten|TIGHTEN_BASELINES=1/.test(decl.tighten))
        out.push(
          `${where}: "tighten" must use --tighten or TIGHTEN_BASELINES=1`
        );
    }
  } else {
    for (const key of ['id', 'check', 'tighten']) {
      if (decl[key] !== undefined)
        out.push(`${where}: "${key}" is only for shrink-only baselines`);
    }
  }
  if (
    decl.semantic === 'exact-match' &&
    !/^Not migrated: .{20,}/.test(decl.reason ?? '')
  )
    out.push(
      `${where}: an exact-match baseline must say "Not migrated: <why>"`
    );
  if (decl.reason !== undefined && typeof decl.reason !== 'string')
    out.push(`${where}: "reason" must be a string`);
  return out;
}

/**
 * Every gap between the tracked baselines and their declarations.
 * @param {{ tracked: string[], declarations: object[], read?: (file: string) => string | null, exists?: (path: string) => boolean }} input
 */
export function validate({
  tracked,
  declarations,
  read = file => readFileSync(join(ROOT, file), 'utf8'),
  exists = path => existsSync(join(ROOT, path)),
}) {
  const problems = declarations.flatMap(declarationProblems);
  const byBaseline = new Map();
  for (const decl of declarations) {
    const seen = byBaseline.get(decl.baseline);
    if (seen)
      problems.push(
        `${decl.baseline} is declared twice (${seen.declaredIn}:${seen.line} and ${decl.declaredIn}:${decl.line})`
      );
    else byBaseline.set(decl.baseline, decl);
    if (typeof decl.baseline === 'string' && !exists(decl.baseline))
      problems.push(
        `${decl.declaredIn}:${decl.line}: ${decl.baseline} does not exist`
      );
  }
  const ids = new Map();
  for (const decl of declarations.filter(item => item.id)) {
    if (ids.has(decl.id))
      problems.push(
        `guard id "${decl.id}" is used by ${ids.get(decl.id)} and ${decl.baseline}`
      );
    ids.set(decl.id, decl.baseline);
  }
  // The declaration lives with the code that reads the baseline, not in an
  // unrelated file that only names it.
  for (const decl of byBaseline.values()) {
    if (typeof decl.baseline !== 'string') continue;
    const text = read(decl.declaredIn) ?? '';
    const rest = text
      .split('\n')
      .filter(line => !line.includes(MARKER))
      .join('\n');
    if (!rest.includes(baseName(decl.baseline)))
      problems.push(
        `${decl.declaredIn}:${decl.line}: declare ${decl.baseline} in the file that reads it (this file never names ${baseName(decl.baseline)})`
      );
  }
  for (const baseline of tracked) {
    if (byBaseline.has(baseline)) continue;
    problems.push(
      `New baseline ${baseline}: declare what happens to it when two green PRs combine. ` +
        `In the checker or test that reads it, add the comment line ` +
        `\`// ${MARKER} {"baseline":"${baseline}","semantic":"shrink-only","id":"...","check":"..."}\`. ` +
        'Prefer scripts/lib/shrink-only-baseline.mjs (growth fails, a shrink passes) or one entry per file; ' +
        'an exact-match baseline fails when two green PRs combine. Semantics: scripts/lib/queue-drift-guards.mjs.'
    );
  }
  return problems;
}

/** The derived registry: one entry per baseline, sorted by path. */
export function deriveRegistry(declarations) {
  return declarations
    .map(({ baseline, semantic, id, check, tighten, reason, declaredIn }) => ({
      baseline,
      semantic,
      ...(id === undefined ? {} : { id }),
      ...(check === undefined ? {} : { check }),
      ...(tighten === undefined ? {} : { tighten }),
      ...(reason === undefined ? {} : { reason }),
      declaredIn,
    }))
    .sort((a, b) => a.baseline.localeCompare(b.baseline));
}

/** Shrink-only guards with a tighten command, for scripts/baselines-tighten.mjs. */
export function tightenCommands(
  registry = deriveRegistry(readDeclarations().declarations)
) {
  return registry
    .filter(entry => entry.semantic === 'shrink-only' && entry.tighten)
    .map(({ id, baseline, tighten }) => ({ id, baseline, tighten }));
}

/** Problems for the checkout at `root`; empty when every baseline is declared. */
export function checkRepo(root = ROOT) {
  const { declarations, problems } = readDeclarations(root);
  return [
    ...problems,
    ...validate({
      tracked: trackedBaselines(listTrackedFiles(root)),
      declarations,
      read: file => {
        try {
          return readFileSync(join(root, file), 'utf8');
        } catch {
          return null;
        }
      },
      exists: path => existsSync(join(root, path)),
    }),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // CI runs a trusted copy of this file against the source checkout in cwd.
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  }).trim();
  if (process.argv.includes('--list')) {
    console.log(
      JSON.stringify(
        deriveRegistry(readDeclarations(root).declarations),
        null,
        2
      )
    );
  } else {
    const problems = checkRepo(root);
    for (const problem of problems)
      console.error(`[queue-drift-guards] ${problem}`);
    if (problems.length > 0) process.exitCode = 1;
    else
      console.log(
        '[queue-drift-guards] every tracked baseline declares its combine semantic'
      );
  }
}
