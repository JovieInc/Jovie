#!/usr/bin/env node
/**
 * node scripts/workflow-dependency-skew-guard.mjs [--check]  fail on dependency skew
 * node scripts/workflow-dependency-skew-guard.mjs --write    regenerate marked sparse lists, lower the ratchet
 *
 * Workflow dependency skew (JOV-17472): a job runs an action or script that
 * is missing from the tree it checked out, because the tree is an old PR head
 * or a hand-typed sparse list. Three rules:
 *
 *   head-checkout  a workflow_run job runs `uses: ./` or a repo script from a
 *                  checkout of the triggering run's head instead of main
 *   generated      a `# sparse-closure:` list differs from the import closure
 *                  of the job's actions and scripts (run --write)
 *   hand-written   a sparse-checkout list without a `# sparse-closure:`
 *                  marker. Existing lists are frozen per workflow in
 *                  scripts/lib/sparse-checkout-handwritten.ratchet.json and
 *                  only shrink.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  handWrittenSparseCounts,
  syncGeneratedSparseLists,
  untrustedHeadExecutions,
  workflowFiles,
} from './lib/sparse-checkout-closure.mjs';

export const RATCHET_PATH =
  'scripts/lib/sparse-checkout-handwritten.ratchet.json';
export const RATCHET_SCHEMA = 'jovie.sparse-checkout-handwritten-ratchet/v1';

/**
 * @param {Record<string, number>} counts
 * @param {Record<string, number>} ratchet
 */
export function ratchetViolations(counts, ratchet) {
  return Object.entries(counts)
    .filter(([file, n]) => n > (ratchet[file] ?? 0))
    .map(([file, n]) => ({ file, found: n, allowed: ratchet[file] ?? 0 }));
}

/**
 * @param {Record<string, number>} counts
 * @param {Record<string, number>} ratchet
 */
export function tighten(counts, ratchet) {
  /** @type {Record<string, number>} */
  const next = {};
  for (const [file, allowed] of Object.entries(ratchet).sort()) {
    const n = counts[file] ?? 0;
    if (n > 0) next[file] = Math.min(allowed, n);
  }
  return next;
}

/**
 * @param {string} cwd
 * @param {{ write?: boolean }} [options]
 */
export function scan(cwd, { write = false } = {}) {
  /** @type {string[]} */
  const headCheckouts = [];
  /** @type {string[]} */
  const drift = [];
  /** @type {string[]} */
  const closureErrors = [];
  for (const name of workflowFiles(cwd)) {
    const path = join(cwd, '.github/workflows', name);
    const workflow = readFileSync(path, 'utf8');
    headCheckouts.push(...untrustedHeadExecutions(name, workflow));
    const { text, errors } = syncGeneratedSparseLists(cwd, workflow);
    closureErrors.push(...errors.map(error => `${name} ${error}`));
    if (text === workflow) continue;
    if (write) writeFileSync(path, text);
    else drift.push(`.github/workflows/${name}`);
  }
  return {
    headCheckouts,
    drift,
    closureErrors,
    counts: handWrittenSparseCounts(cwd),
  };
}

function root() {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  });
  return top.status === 0 ? top.stdout.trim() : process.cwd();
}

export function main(argv = process.argv.slice(2), cwd = root()) {
  const write = argv.includes('--write');
  const ratchetPath = join(cwd, RATCHET_PATH);
  const { headCheckouts, drift, closureErrors, counts } = scan(cwd, { write });
  const ratchet = existsSync(ratchetPath)
    ? JSON.parse(readFileSync(ratchetPath, 'utf8')).entries
    : {};
  if (write) {
    writeFileSync(
      ratchetPath,
      `${JSON.stringify({ schema: RATCHET_SCHEMA, entries: tighten(counts, ratchet) }, null, 2)}\n`
    );
  }
  const grown = ratchetViolations(counts, ratchet);
  const failures = [
    ...headCheckouts.map(line => `[head-checkout] ${line}`),
    ...closureErrors.map(line => `[generated] ${line}`),
    ...drift.map(
      file =>
        `[generated] ${file}: a # sparse-closure: list is stale; run node scripts/workflow-dependency-skew-guard.mjs --write`
    ),
    ...grown.map(
      v =>
        `[hand-written] ${v.file}: ${v.found} hand-written sparse-checkout lists, ${v.allowed} allowed; put a # sparse-closure: marker above sparse-checkout: and run --write`
    ),
  ];
  if (failures.length > 0) {
    console.error(
      'workflow-dependency-skew-guard: dependency skew (JOV-17472):'
    );
    for (const line of failures) console.error(`  ${line}`);
    return 1;
  }
  const remaining = Object.values(counts).reduce((total, n) => total + n, 0);
  const slack = Object.entries(ratchet).filter(
    ([file, n]) => (counts[file] ?? 0) < n
  ).length;
  console.log(
    `workflow-dependency-skew-guard: ok; ${remaining} hand-written sparse list${remaining === 1 ? '' : 's'} left${slack ? `, ${slack} ratchet entr${slack === 1 ? 'y' : 'ies'} can shrink (run --write)` : ''}`
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(main());
}
