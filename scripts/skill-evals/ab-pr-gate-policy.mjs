#!/usr/bin/env node
// Extract trusted A/B gate scripts from a base SHA (merge base / main tip).

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const API_CLIENT_ARCHIVE = ['packages', 'api-client'].join('/');

export const AB_GATE_ARCHIVE_PATHS = [
  'scripts/skill-evals',
  'scripts/output-quality',
  'scripts/skill-catalog.mjs',
  'scripts/skill-lint.mjs',
  'scripts/lib/child-process.mjs',
  API_CLIENT_ARCHIVE,
  'apps/web/lib/ai/routing.json',
];

/** Head blobs overlaid onto the base archive until main carries the CI emulator. */
export const AB_GATE_HEAD_BOOTSTRAP_PATHS = [
  'scripts/skill-evals/ab-ci-relay-emulator.mjs',
  'scripts/skill-evals/ab-pr-gate-ci.mjs',
  'scripts/skill-evals/ab-receipt.mjs',
  'scripts/skill-evals/ab-ci-budget.mjs',
];

/**
 * @param {{ policySha: string, destDir?: string }} options
 */
export function materializeAbGatePolicy({
  policySha,
  destDir = process.env.AB_GATE_POLICY_DIR,
}) {
  if (!/^[0-9a-f]{40}$/.test(policySha)) {
    throw new Error('materializeAbGatePolicy needs a 40-char policySha');
  }
  const dir =
    destDir ?? resolve(process.env.RUNNER_TEMP ?? '/tmp', 'ab-gate-policy');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const paths = AB_GATE_ARCHIVE_PATHS.join(' ');
  execFileSync(
    'bash',
    ['-lc', `git archive "${policySha}" ${paths} | tar -x -C "${dir}"`],
    {
      stdio: 'inherit',
    }
  );
  return resolve(dir, 'scripts/skill-evals');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const sha =
    process.env.AB_GATE_POLICY_SHA ??
    process.env.PR_BASE_SHA ??
    process.env.GROUP_BASE;
  const dir = materializeAbGatePolicy({ policySha: sha });
  console.log(dir);
}
