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

  const unitWebIf =
    "steps.reuse.outputs.reuse != 'true' && matrix.role == 'guard-unit' && steps.scope.outputs.web == 'true'";
  const unitSteps = jobs.unit.steps;
  const unitWeb = unitSteps.find(
    step => step.name === 'Run web unit tests related to the exact PR diff'
  );
  if (unitWeb && !unitSteps.some(step => step.id === 'node-compile-cache')) {
    const quarantineIndex = unitSteps.findIndex(
      step => step.name === 'Load quarantined unit tests'
    );
    assert.ok(quarantineIndex >= 0);
    unitSteps.splice(quarantineIndex + 1, 0, {
      name: 'Restore V8 node compile cache',
      if: unitWebIf,
      id: 'node-compile-cache',
      uses: 'actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
      with: {
        path: '${{ runner.temp }}/node-compile-cache',
        key: "jovie-node-compile-cache-v1-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('.nvmrc', 'pnpm-lock.yaml') }}-run-${{ github.run_id }}-job-${{ strategy.job-index }}",
        'restore-keys':
          "jovie-node-compile-cache-v1-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('.nvmrc', 'pnpm-lock.yaml') }}-\njovie-node-compile-cache-v1-${{ runner.os }}-${{ runner.arch }}-\n",
      },
    });
    unitWeb.env = {
      ...unitWeb.env,
      NODE_COMPILE_CACHE: '${{ runner.temp }}/node-compile-cache',
    };
    const webIndex = unitSteps.indexOf(unitWeb);
    unitSteps.splice(webIndex + 1, 0, {
      name: 'Save V8 node compile cache',
      if: `${unitWebIf} && !cancelled() && steps.node-compile-cache.outcome == 'success' && steps.node-compile-cache.outputs.cache-hit != 'true'`,
      uses: 'actions/cache/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9',
      with: {
        path: '${{ runner.temp }}/node-compile-cache',
        key: '${{ steps.node-compile-cache.outputs.cache-primary-key }}',
      },
    });
  }

  return expected;
}
