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
  executedScriptPaths,
  normalizeSparse,
} from './lib/sparse-checkout-closure.mjs';
import {
  checkoutPath,
  handWrittenSparseCounts,
  isCheckout,
  jobStepBlocks,
  LOCAL_USES,
  runBody,
  splitJobs,
  syncGeneratedSparseLists,
  underPrefix,
  workflowFiles,
} from './lib/workflow-sparse-checkout.mjs';

export const RATCHET_PATH =
  'scripts/lib/sparse-checkout-handwritten.ratchet.json';
export const RATCHET_SCHEMA = 'jovie.sparse-checkout-handwritten-ratchet/v1';

const UNTRUSTED_REF =
  /github\.event\.(?:workflow_run\.head_(?:sha|branch)|pull_request\.head\.(?:sha|ref)|workflow_run\.pull_requests)/;
const HEAD_CHECKOUT_EXCEPTION = /#\s*head-checkout-exception:\s*\S/;
/**
 * The `ref:` value of a checkout step, folded scalars included.
 * @param {string} step
 */
function checkoutRef(step) {
  const lines = step.split('\n');
  const at = lines.findIndex(line => /^\s+ref:/.test(line));
  if (at === -1) return '';
  const indent = (lines[at]?.match(/^\s*/)?.[0] ?? '').length;
  const value = [lines[at] ?? ''];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && (line.match(/^\s*/)?.[0] ?? '').length <= indent) break;
    value.push(line);
  }
  return value.join('\n');
}

/** @param {string} workflow */
function triggers(workflow) {
  const jobsAt = workflow.search(/^jobs:/m);
  return jobsAt === -1 ? workflow : workflow.slice(0, jobsAt);
}

/**
 * A workflow_run job that checks out the triggering run's head and then runs
 * a local action or repo script from that tree executes whatever the old PR
 * head had, so an action or helper added on main later is missing there.
 * Trusted code comes from main; PR content goes to its own `path:`. A job
 * that must execute the exact head it analyzes says why on that checkout with
 * `# head-checkout-exception: <reason>`.
 * @param {string} workflowName
 * @param {string} workflow
 */
export function untrustedHeadExecutions(workflowName, workflow) {
  if (!/^\s+workflow_run:/m.test(triggers(workflow))) return [];
  const lines = workflow.split('\n');
  /** @type {string[]} */
  const findings = [];
  for (const { name: job } of splitJobs(workflow)) {
    /** @type {Map<string, boolean>} */
    const untrusted = new Map();
    for (const step of jobStepBlocks(lines, job)) {
      if (isCheckout(step.text)) {
        untrusted.set(
          checkoutPath(step.text),
          UNTRUSTED_REF.test(checkoutRef(step.text)) &&
            !HEAD_CHECKOUT_EXCEPTION.test(step.text)
        );
        continue;
      }
      /** @type {string[]} */
      const executed = [
        ...[...step.text.matchAll(LOCAL_USES)].map(match => match[1] ?? ''),
        ...executedScriptPaths(runBody(step.text)),
      ].map(normalizeSparse);
      for (const path of executed) {
        const owner = [...untrusted.keys()]
          .filter(prefix => !prefix || underPrefix(path, prefix))
          .sort((a, b) => b.length - a.length)[0];
        if (owner === undefined || !untrusted.get(owner)) continue;
        findings.push(
          `${workflowName} ${job}: runs ${path} from a checkout of the triggering run's head (${owner || 'workspace root'}); check out trusted main for actions and scripts and read PR content into its own path`
        );
      }
    }
  }
  return findings;
}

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
