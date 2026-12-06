import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';

/** Read the workflow CI would check when the branch has no workflow edits. */
export function loadSourceValidationWorkflows(root) {
  const path = '.github/workflows/source-validation.yml';
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const baseline = git('show', `origin/main:${path}`);
  const checkout = readFileSync(resolve(root, path), 'utf8');
  const ancestor = git('merge-base', 'origin/main', 'HEAD').trim();
  const workflow =
    checkout === git('show', `${ancestor}:${path}`) ? baseline : checkout;
  return { workflow: load(workflow), baseline: load(baseline) };
}

const restoreName = 'Restore pinned validation tool releases';
const cachePath = '/tmp/jovie-validation-releases';
const keyPrefix = 'validation-releases-${{ runner.os }}-${{ runner.arch }}-';

/**
 * Exact expected delta to the reusable original-job contract. The comparison
 * still checks every other step, job permission, runner, and blocking condition.
 * @template T
 * @param {T} baseline
 * @returns {T}
 */
export function withValidationReleaseCaches(baseline) {
  const expected = structuredClone(baseline);
  const { jobs } =
    /** @type {{jobs: Record<string, {steps: Array<{name?: string, id?: string, if?: string, env?: Record<string, string>, uses?: string, with?: Record<string, string>}>}>}} */ (
      /** @type {unknown} */ (expected)
    );
  const scanner = jobs.security.steps.find(
    step => step.name === 'Restore pinned scanner binaries'
  );
  assert.ok(scanner?.with);
  const privacyLintIsOnBase = jobs.security.steps.some(
    step => step.name === 'Privacy lint (added lines)'
  );
  scanner.with.path =
    '/tmp/trufflehog-3.99.8\n/tmp/gitleaks-8.21.2\n' +
    (privacyLintIsOnBase ? '/tmp/betterleaks-1.10.1\n' : '');
  scanner.with.key =
    "secret-scanner-pair-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('scripts/security/scanner-pins.txt') }}";

  const consumers = [
    ['migration', 'Lint added or changed migration SQL', ''],
    [
      'unit',
      'Validate disk-read source contracts from trusted base',
      'source_guard_merge',
    ],
  ];
  for (const [job, consumerName, beforeId] of consumers) {
    const steps = jobs[job].steps;
    const consumer = steps.find(step => step.name === consumerName);
    assert.ok(consumer);
    consumer.env = { ...consumer.env, PINNED_RELEASE_CACHE_DIR: cachePath };
    if (steps.some(step => step.name === restoreName)) continue;
    const index = steps.findIndex(step =>
      beforeId ? step.id === beforeId : step === consumer
    );
    assert.ok(index >= 0);
    steps.splice(index, 0, {
      name: restoreName,
      if: beforeId
        ? "steps.reuse.outputs.reuse != 'true' && matrix.shard == '4/4'"
        : consumer.if,
      uses: 'actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
      with: {
        path: cachePath,
        key:
          keyPrefix +
          "${{ hashFiles('scripts/db/lint-changed-migrations.mjs', 'scripts/invariants/oasdiff-breaking-change.mjs') }}",
        'restore-keys': `${keyPrefix}\n`,
      },
    });
  }
  return expected;
}
