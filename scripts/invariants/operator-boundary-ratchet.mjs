#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/operator-boundary-ratchet.baseline.json","semantic":"combine-safe"}
/**
 * Operator boundary ratchet (JOVI-195 / TIM-228: Jovie/Ovie deploy boundary).
 *
 * Ovie is the operator surface of the same monorepo and shell (canon/PRODUCT.md,
 * `pnpm run surfaces:check`), but it is shipped from the customer deploy, so
 * every customer file that imports operator code widens what a customer route
 * bundles, what its secrets reach, and what a later deploy split must untangle.
 * This gate counts, per customer file under apps/web, the import / re-export /
 * dynamic-import edges that point INTO the operator trees:
 *
 *   lib/ovie, components/features/admin (also reachable through the features alias),
 *   app/api/{admin,ovie,hud}, app/api/internal/ovie,
 *   app/app/(shell)/admin, app/hud, app/hud-tv, app/(auth)/ovie
 *
 * Files inside those trees are the operator surface and are not counted as
 * importers. Counts live in operator-boundary-ratchet.baseline.json and may
 * only go down; a new edge, or a new importing file, fails. Relative and
 * aliased (at-slash) specifiers are both resolved; `require()` and path strings that
 * are not import specifiers are not covered.
 *
 *   node scripts/invariants/operator-boundary-ratchet.mjs           check
 *   node scripts/invariants/operator-boundary-ratchet.mjs --write   shrink the ledger (never grows it)
 *   node scripts/invariants/operator-boundary-ratchet.mjs --init    (re)create the ledger from today's tree
 *
 * Never raise the baseline to make a change pass: move the shared piece out of
 * the operator tree, or lazy-load it behind an operator-only branch.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE_PATH =
  'scripts/invariants/operator-boundary-ratchet.baseline.json';
export const WEB = 'apps/web';

/** Operator trees, relative to apps/web, matched on a resolved module path. */
export const OPERATOR_TREES = [
  'lib/ovie',
  'components/features/admin',
  'app/api/admin',
  'app/api/ovie',
  'app/api/hud',
  'app/api/internal/ovie',
  'app/app/(shell)/admin',
  'app/hud',
  'app/hud-tv',
  'app/(auth)/ovie',
];

const EXCLUDED_PATHS = [
  /(^|\/)node_modules\//u,
  /\.d\.ts$/u,
  /(^|\/)(__tests__|__mocks__|tests|e2e)\//u,
  /\.(test|spec|stories|test-helpers)\.[cm]?[jt]sx?$/u,
  /\.(test|spec|stories|test-helpers)\./u,
  /(^|\/)(generated|__generated__)\//u,
  /(^|\/)\.next\//u,
];

const inTree = (path, tree) => path === tree || path.startsWith(`${tree}/`);

export const isOperatorPath = path =>
  OPERATOR_TREES.some(tree => inTree(path, tree));

export function isScanned(file) {
  const rel = file.startsWith(`${WEB}/`) ? file.slice(WEB.length + 1) : null;
  return (
    rel !== null &&
    /\.tsx?$/u.test(file) &&
    !EXCLUDED_PATHS.some(re => re.test(file)) &&
    !isOperatorPath(rel)
  );
}

/** Candidate apps/web-relative paths a specifier can resolve to. */
export function resolveSpecifier(specifier, file) {
  if (specifier.startsWith('.')) {
    const dir = posix.dirname(file.slice(WEB.length + 1));
    return [posix.normalize(posix.join(dir, specifier))];
  }
  if (!specifier.startsWith('@/')) return [];
  const sub = specifier.slice(2);
  if (sub.startsWith('features/')) return [`components/${sub}`, sub];
  if (sub.startsWith('app/')) return [sub, `app/app/${sub.slice(4)}`];
  return [sub];
}

const hitsOperator = (specifier, file) =>
  resolveSpecifier(specifier, file).some(isOperatorPath);

/** Operator-bound import edges in one file. */
export function countSource(text, file) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  let count = 0;
  const check = literal => {
    if (
      literal &&
      ts.isStringLiteralLike(literal) &&
      hitsOperator(literal.text, file)
    )
      count += 1;
  };
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      check(node.moduleSpecifier);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      check(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return count;
}

/** { file: n } for the given files. */
export function scan(files, read) {
  const found = {};
  for (const file of files) {
    if (!isScanned(file)) continue;
    const text = read(file);
    if (!text || !/ovie|admin|hud|\.\.?\//u.test(text)) continue;
    const n = countSource(text, file);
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
      `${total} customer→operator import edge(s), baseline allows ${baseline.total}. Move the shared piece out of the operator tree or lazy-load it behind an operator-only branch; never raise the baseline.`
    );
  for (const [file, n] of Object.entries(found)) {
    const allowed = baseline.files[file] ?? 0;
    if (n > allowed)
      violations.push(
        `${file} has ${n} operator import edge(s), baseline allows ${allowed}.`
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
  return execFileSync('git', ['ls-files', '-z', WEB], {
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
          schema: 'jovie-operator-boundary-ratchet-baseline/v1',
          rule: 'Shrink-only count of import edges from customer code in apps/web into the operator trees (lib/ovie, components/features/admin, admin/ovie/hud routes). Never raise it: move the shared piece out of the operator tree or lazy-load it behind an operator-only branch. When a count drops, run --write to lock the floor lower.',
          total,
          files: found,
        },
        null,
        2
      )}\n`
    );
    console.log(
      `operator-boundary-ratchet: baseline written (${total} edges in ${Object.keys(found).length} files)`
    );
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
    console.log('operator-boundary-ratchet: baseline shrunk');
    return;
  }
  const { violations, shrinkable } = compare(found, baseline);
  for (const s of shrinkable)
    console.log(
      `operator-boundary-ratchet: ${s.file} is down to ${s.now} from ${s.allowed}; run "node scripts/invariants/operator-boundary-ratchet.mjs --write" to lock it in`
    );
  if (violations.length) {
    for (const v of violations)
      console.error(`operator-boundary-ratchet: ${v}`);
    process.exit(1);
  }
  console.log(
    `operator-boundary-ratchet: ${total} customer→operator edge(s) in ${Object.keys(found).length} file(s), baseline ${baseline.total}`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
