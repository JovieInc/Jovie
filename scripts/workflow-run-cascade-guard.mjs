#!/usr/bin/env node
/**
 * node scripts/workflow-run-cascade-guard.mjs
 *
 * Trigger hygiene (docs/ci/trigger-hygiene.md, JOV-17168): a `workflow_run`
 * consumer that listens on every ref multiplies hosted runs (~1 min minimum
 * each when any job boots). GitHub can filter at `on:` with branches,
 * branches-ignore, paths, or paths-ignore so non-matching completions never
 * create a run.
 *
 * This guard fails when a PR ADDS an unscoped `workflow_run:` block to a
 * workflow file. Grandfathered listeners are listed in
 * canon/workflow-run-filter-allowlist.json with a justification and a live
 * automation-registry id.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { workflowTriggers } from './lib/workflow-triggers.mjs';
import {
  collectAddedLines,
  diffBase,
  isCommentLine,
  liveRegistryIds,
  WORKFLOW_SCOPE,
} from './schedule-trigger-guard.mjs';

export const ALLOWLIST_PATH = 'canon/workflow-run-filter-allowlist.json';
export const ALLOWLIST_SCHEMA = 'jovie-workflow-run-filter-allowlist/v1';

const FILTER_KEYS = ['branches', 'branches-ignore', 'paths', 'paths-ignore'];

/** @param {unknown} config */
export function workflowRunHasRefFilter(config) {
  if (!config || typeof config !== 'object') return false;
  return FILTER_KEYS.some(
    key => config[key] !== undefined && config[key] !== null
  );
}

/**
 * @param {string} text workflow YAML
 * @returns {string[]} event names that have workflow_run without ref/path filters
 */
export function unfilteredWorkflowRunTriggers(text) {
  const triggers = workflowTriggers(text);
  const block = triggers.workflow_run;
  if (!block) return [];
  const entries = Array.isArray(block) ? block : [block];
  const bad = [];
  for (const entry of entries) {
    if (!workflowRunHasRefFilter(entry)) bad.push('workflow_run');
  }
  return bad.length ? ['workflow_run'] : [];
}

/** @param {string} root */
export function loadAllowlist(root) {
  const path = join(root, ALLOWLIST_PATH);
  if (!existsSync(path)) return [];
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { invalid: `${ALLOWLIST_PATH} is not valid JSON` };
  }
  if (parsed?.schema !== ALLOWLIST_SCHEMA) {
    return {
      invalid: `${ALLOWLIST_PATH} must declare schema ${ALLOWLIST_SCHEMA}`,
    };
  }
  return Array.isArray(parsed.entries) ? parsed.entries : [];
}

/**
 * @param {{ added: Map<string, string[]>, allowlist: unknown, registryIds: Set<string>, root?: string }} input
 */
export function evaluateViolations({
  added,
  allowlist,
  registryIds,
  root = process.cwd(),
}) {
  if (allowlist && typeof allowlist === 'object' && 'invalid' in allowlist) {
    return [String(allowlist.invalid)];
  }
  const errors = [];
  const entries = Array.isArray(allowlist) ? allowlist : [];
  const allowlisted = new Map();
  for (const entry of entries) {
    if (!entry?.file || !entry?.justification || !entry?.registryId) {
      errors.push(
        `${ALLOWLIST_PATH}: every entry needs file, justification and registryId`
      );
      continue;
    }
    if (!registryIds.has(entry.registryId)) {
      errors.push(
        `${ALLOWLIST_PATH}: ${entry.registryId} is not a live canon/automation-registry.jsonl id`
      );
    }
    allowlisted.set(entry.file, entry);
  }

  for (const [file, lines] of added) {
    if (!WORKFLOW_SCOPE.test(file)) continue;
    const codeLines = lines.filter(line => !isCommentLine(line));
    const addsWorkflowRun = codeLines.some(line =>
      /^\s*workflow_run:\s*$/.test(line)
    );
    if (
      !addsWorkflowRun &&
      !codeLines.some(line => line.includes('workflow_run:'))
    ) {
      continue;
    }
    const fullPath = join(root, file);
    if (!existsSync(fullPath)) continue;
    const text = readFileSync(fullPath, 'utf8');
    const unfiltered = unfilteredWorkflowRunTriggers(text);
    if (unfiltered.length === 0) continue;
    if (allowlisted.has(file)) continue;
    errors.push(
      `${file}: workflow_run listener lacks branches, branches-ignore, paths, or paths-ignore (JOV-17168 / docs/ci/trigger-hygiene.md). Narrow at on: or add ${ALLOWLIST_PATH} with a live registry id.`
    );
  }
  return errors;
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  const base = diffBase(root);
  if (!base) {
    process.stdout.write(
      'workflow-run-cascade-guard: no diff base (origin/main); skipping\n'
    );
    return 0;
  }
  const added = collectAddedLines(root, base);
  const errors = evaluateViolations({
    added,
    allowlist: loadAllowlist(root),
    registryIds: liveRegistryIds(root),
    root,
  });
  for (const error of errors)
    process.stderr.write(`workflow-run-cascade-guard: ${error}\n`);
  process.stdout.write(
    `workflow-run-cascade-guard: ${errors.length ? 'FAIL' : 'ok'} (base ${base.slice(0, 10)}, ${added.size} changed file(s) with additions scanned)\n`
  );
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main());
}
