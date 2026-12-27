#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"docs/design-system/looks-right.baseline.json","semantic":"combine-safe"}
/**
 * Looks-right ratchet (JOV-17939).
 *
 *   node scripts/design/looks-right.mjs check [--base origin/main]
 *   node scripts/design/looks-right.mjs status [--receipt pen-receipt.json]
 *   node scripts/design/looks-right.mjs shrink
 *
 * check reads pen-bindings.json and looks-right.baseline.json (plus their
 * base-branch copies and the PR's added files) and exits 1 when a screen
 * arrives without a design, a passing screen stops passing, or the baseline
 * grows or goes stale. No browser. shrink rewrites the baseline to drop
 * routes that now pass and refresh verdicts; it never adds a route.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkLooksRight,
  isPass,
  LOOKS_RIGHT_BASELINE_PATH,
  LOOKS_RIGHT_BASELINE_SCHEMA,
  looksRightVerdicts,
} from './looks-right-lib.mjs';
import { BINDINGS_PATH, loadBindings, REPO_ROOT } from './pen-bindings-lib.mjs';

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : undefined;
}

function git(root, args) {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function jsonAt(root, ref, path) {
  const text = git(root, ['show', `${ref}:${path}`]);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function writeBaseline(root, baseline) {
  const sorted = Object.fromEntries(
    Object.entries(baseline.routes).sort(([a], [b]) => a.localeCompare(b))
  );
  writeFileSync(
    join(root, LOOKS_RIGHT_BASELINE_PATH),
    `${JSON.stringify({ schema: LOOKS_RIGHT_BASELINE_SCHEMA, _comment: baseline._comment, routes: sorted }, null, 2)}\n`
  );
}

export function main(
  argv = process.argv.slice(2),
  { root = REPO_ROOT, out = console.log, err = console.error } = {}
) {
  const [cmd] = argv;
  const bindings = loadBindings(root, BINDINGS_PATH);
  const readBaseline = () =>
    JSON.parse(readFileSync(join(root, LOOKS_RIGHT_BASELINE_PATH), 'utf8'));
  if (cmd === 'status') {
    const receiptPath = arg(argv, 'receipt');
    const receipt = receiptPath
      ? JSON.parse(readFileSync(receiptPath, 'utf8'))
      : null;
    const verdicts = looksRightVerdicts(bindings, { receipt });
    for (const v of verdicts)
      out(`${v.verdict.padEnd(9)} ${v.route.padEnd(28)} ${v.reason}`);
    out(
      `[looks-right] ${verdicts.filter(isPass).length} of ${verdicts.length} screens look right`
    );
    return 0;
  }
  if (cmd === 'shrink') {
    const baseline = readBaseline();
    const current = new Map(
      looksRightVerdicts(bindings).map(v => [v.route, v])
    );
    const routes = {};
    for (const route of Object.keys(baseline.routes ?? {})) {
      const v = current.get(route);
      if (v && !isPass(v)) routes[route] = v.verdict;
    }
    writeBaseline(root, { ...baseline, routes });
    out(
      `[looks-right] baseline ${Object.keys(baseline.routes ?? {}).length} -> ${Object.keys(routes).length}`
    );
    return 0;
  }
  if (cmd === 'check') {
    const base = arg(argv, 'base');
    let baseline;
    try {
      baseline = readBaseline();
    } catch (error) {
      err(
        `[looks-right] x cannot read ${LOOKS_RIGHT_BASELINE_PATH}: ${error.message}`
      );
      return 1;
    }
    if (
      base &&
      git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]) ===
        null
    ) {
      err(
        `[looks-right] x base ${base} is not in this checkout; fetch it (actions/checkout fetch-depth: 0) so the ratchet can compare against it`
      );
      return 1;
    }
    const baseBaseline = base
      ? jsonAt(root, base, LOOKS_RIGHT_BASELINE_PATH)
      : null;
    const baseBindings = base ? jsonAt(root, base, BINDINGS_PATH) : null;
    const added = base
      ? (
          git(root, [
            'diff',
            '--name-only',
            '--diff-filter=A',
            `${base}...HEAD`,
          ]) ?? ''
        )
          .split('\n')
          .filter(Boolean)
      : [];
    const tracked = (git(root, ['ls-files']) ?? '').split('\n').filter(Boolean);
    const { errors, verdicts } = checkLooksRight({
      bindings,
      baseline,
      baseBaseline,
      baseBindings,
      addedFiles: added,
      trackedFiles: tracked.length ? tracked : null,
    });
    for (const e of errors) err(`[looks-right] x ${e}`);
    out(
      `[looks-right] ${verdicts.filter(isPass).length} of ${verdicts.length} screens look right; baseline holds ${Object.keys(baseline.routes ?? {}).length}${base ? ` (base ${base}: ${baseBaseline ? Object.keys(baseBaseline.routes ?? {}).length : 'none'})` : ''}`
    );
    return errors.length ? 1 : 0;
  }
  err(
    'usage: looks-right.mjs check [--base <ref>] | status [--receipt <file>] | shrink'
  );
  return 2;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  process.exitCode = main();
