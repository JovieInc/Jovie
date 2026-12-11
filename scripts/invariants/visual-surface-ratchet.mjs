#!/usr/bin/env node
/**
 * Rendered-UI surface ratchet (JOV-16988, mirrors the ios-settings fix).
 *
 * The PR visual router routes a changed file to a deterministic capture
 * surface. A file it cannot route becomes `unsupported-surface`, and the
 * fail-closed evidence gate then rejects the PR — including changes that are
 * correct, because no capture of that surface exists to review.
 *
 * That is a trap: a new UI file under apps/web/components/features/ or
 * apps/web/lib/ can make its own PR permanently unmergeable, and nothing says
 * so until the Rendered UI lane runs five minutes in. This gate says so at
 * authoring time instead.
 *
 * Every in-scope file the router cannot route must either:
 *   - resolve to a registered capture surface (a story route, page route, or
 *     any other registration in .github/scripts/pr-visual-capture-surfaces.mjs),
 *   - be listed in .github/scripts/pr-visual-non-rendering-files.mjs as
 *     non-rendering, or
 *   - already be in this shrink-only ledger.
 *
 * The ledger exists because the tree has a large pre-existing tail the router
 * never learned (475 files today). A new entry is the thing to refuse: register
 * the surface, or declare the file non-rendering.
 *
 *   node scripts/invariants/visual-surface-ratchet.mjs            check
 *   node scripts/invariants/visual-surface-ratchet.mjs --write    shrink the ledger
 *   node scripts/invariants/visual-surface-ratchet.mjs --init     (re)create it
 *   node scripts/invariants/visual-surface-ratchet.mjs --inventory  unsupported counts by area
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeChangedFiles } from '../../.github/scripts/pr-visual-capture-surfaces.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE_PATH =
  'scripts/invariants/visual-surface-ratchet.baseline.json';

/** Directories whose UI files the router is expected to be able to capture. */
export const SCOPES = ['apps/web/components/features/', 'apps/web/lib/'];

/** Only TSX renders; a .ts module has no surface of its own to capture. */
const IN_SCOPE = /\.tsx$/u;

/** Tests, stories and shared test fixtures are not surfaces. */
const NOT_A_SURFACE =
  /\.(?:test|spec|stories?)\.|\.test-helpers\.|__tests__\//u;

export const UNSUPPORTED = 'unsupported-surface';

/** Files the router routes to no surface, given today's tree. */
export function unsupportedSurfaces(files) {
  const found = {};
  for (const file of files) {
    const routing = routeChangedFiles([file]);
    const missing = (routing.missingCoverage ?? []).some(
      entry => entry.reason === UNSUPPORTED
    );
    if (missing) found[file] = UNSUPPORTED;
  }
  return found;
}

/** Tracked files in scope, sorted. */
export function scopedFiles(root = ROOT) {
  const listed = execFileSync(
    'git',
    ['ls-files', '--cached', '--', ...SCOPES.map(s => s.replace(/\/$/u, ''))],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  return listed
    .split('\n')
    .filter(Boolean)
    .filter(file => IN_SCOPE.test(file) && !NOT_A_SURFACE.test(file))
    .sort();
}

/** Growth is a new path; shrink is an entry the router now routes. */
export function compare(found, baseline) {
  const violating = Object.keys(found)
    .filter(file => !Object.hasOwn(baseline.files, file))
    .sort();
  const shrinkable = Object.keys(baseline.files)
    .filter(file => !Object.hasOwn(found, file))
    .sort();
  return { violating, shrinkable };
}

export function area(file) {
  const parts = file.split('/');
  return parts.slice(0, 4).join('/');
}

const READ = file => {
  try {
    return readFileSync(resolve(ROOT, file), 'utf8');
  } catch {
    return null;
  }
};

function main() {
  const args = new Set(process.argv.slice(2));
  const found = unsupportedSurfaces(scopedFiles());

  if (args.has('--inventory')) {
    const areas = {};
    for (const file of Object.keys(found))
      areas[area(file)] = (areas[area(file)] ?? 0) + 1;
    console.log(
      JSON.stringify({ total: Object.keys(found).length, areas }, null, 2)
    );
    return;
  }

  if (args.has('--init')) {
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify(
        {
          schema: 'jovie-visual-surface-ratchet-baseline/v1',
          rule: 'Shrink-only list of non-test TSX files under apps/web/components/features/ and apps/web/lib/ that the PR visual router routes to unsupported-surface. Never add a row: register the capture surface, or declare the file non-rendering in .github/scripts/pr-visual-non-rendering-files.mjs. When a file becomes routable, run --write to shrink the ledger.',
          files: found,
        },
        null,
        2
      )}\n`
    );
    console.log(
      `visual-surface-ratchet: baseline written (${Object.keys(found).length} unrouted surfaces)`
    );
    return;
  }

  const baseline = JSON.parse(
    READ(BASELINE_PATH) ??
      (() => {
        console.error(
          `visual-surface-ratchet: ${BASELINE_PATH} is missing; run --init`
        );
        process.exit(1);
      })()
  );

  if (args.has('--write')) {
    const kept = {};
    for (const file of Object.keys(baseline.files))
      if (found[file]) kept[file] = UNSUPPORTED;
    writeFileSync(
      resolve(ROOT, BASELINE_PATH),
      `${JSON.stringify({ ...baseline, files: kept }, null, 2)}\n`
    );
    console.log(
      `visual-surface-ratchet: ledger shrunk ${Object.keys(baseline.files).length} -> ${Object.keys(kept).length}`
    );
    return;
  }

  const { violating, shrinkable } = compare(found, baseline);
  for (const file of shrinkable)
    console.log(
      `visual-surface-ratchet: ${file} now routes to a surface; run "node scripts/invariants/visual-surface-ratchet.mjs --write" to lock it in`
    );
  if (violating.length) {
    for (const file of violating)
      console.error(
        `visual-surface-ratchet: ${file} routes to unsupported-surface, so no change to it can pass the Rendered UI lane. Register its capture surface in .github/scripts/pr-visual-story-capture*.mjs, or list it in .github/scripts/pr-visual-non-rendering-files.mjs when it renders nothing.`
      );
    process.exit(1);
  }
  console.log(
    `visual-surface-ratchet: ${Object.keys(found).length} unrouted surface(s), ledger ${Object.keys(baseline.files).length}, no new ones`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
