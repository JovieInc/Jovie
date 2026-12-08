import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

/** @param {string} cwd */
export function readSourceValidationBase(cwd) {
  const options = { cwd, encoding: /** @type {const} */ ('utf8') };
  const base = execFileSync(
    'git',
    ['merge-base', 'HEAD', 'origin/main'],
    options
  ).trim();
  return execFileSync(
    'git',
    ['show', `${base}:.github/workflows/source-validation.yml`],
    options
  );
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
  const scannerCacheKey =
    "secret-scanner-pair-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('scripts/security/scanner-pins.txt') }}";
  // Only normalize the older cache shape. Once main uses the new cache key,
  // compare the full path list so newer scanner entries stay under contract.
  if (scanner.with.key !== scannerCacheKey) {
    scanner.with.path = '/tmp/trufflehog-3.99.8\n/tmp/gitleaks-8.21.2\n';
    scanner.with.key = scannerCacheKey;
  }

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

/** Apply only the pinned-base change to the legacy advisory step.
 * @template {{jobs: Record<string, {steps: Array<{name?: string, run?: string, env?: Record<string, string>}>}>}} T
 * @param {T} baseline
 */
export function withPinnedAdvisoryBase(baseline) {
  const step = baseline.jobs.deterministic.steps.find(
    candidate => candidate.name === 'Agent first-attempt invariants (advisory)'
  );
  const oldTail = [
    'git fetch --no-tags origin "${{ github.base_ref }}"',
    'base="$(git rev-parse \'origin/${{ github.base_ref }}^{commit}\')"',
    'GITHUB_BASE_SHA="$base" GITHUB_HEAD_SHA="$EXPECTED_HEAD" node --run agent-context:first-attempt',
  ].join('\n');
  if (step?.run?.includes(oldTail)) {
    step.env = {
      ...step.env,
      GITHUB_BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    };
    step.run = step.run.replace(
      oldTail,
      '# Keep the exact event base pinned by the control-contracts setup.\n' +
        'GITHUB_HEAD_SHA="$EXPECTED_HEAD" node --run agent-context:first-attempt'
    );
  }
  return baseline;
}
