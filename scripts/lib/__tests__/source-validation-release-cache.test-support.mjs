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

/** Exact reviewed action bumps; any other pin change still fails the contract. */
const REVIEWED_ACTION_BUMPS = new Map([
  [
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
  ],
  [
    'actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e',
    'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5',
  ],
  [
    'actions/create-github-app-token@64ab729a6294000f5aa4a4bc0b73d1f32bc45510',
    'actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e',
  ],
  [
    'actions/dependency-review-action@a1d282b36b6f3519aa1f3fc636f609c47dddb294',
    'actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec',
  ],
]);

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
    /** @type {{jobs: Record<string, {steps: Array<{name?: string, id?: string, if?: string, env?: Record<string, string>, uses?: string, run?: string, with?: Record<string, string>}>}>}} */ (
      /** @type {unknown} */ (expected)
    );
  for (const step of Object.values(jobs).flatMap(job => job.steps ?? [])) {
    const bumped = REVIEWED_ACTION_BUMPS.get(step.uses ?? '');
    if (bumped) step.uses = bumped;
  }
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
  // The coverage build reads the same Next compiler archive through the shared
  // composite action instead of a bare actions/cache/restore. Normalize the
  // older shape so path, key and restore-keys stay pinned by this contract.
  const coverageRestore = jobs.coverage.steps.find(
    step => step.name === 'Restore Next build cache (read-only)'
  );
  assert.ok(coverageRestore);
  if (coverageRestore.uses !== './.github/actions/ci-workspace-setup') {
    coverageRestore.uses = './.github/actions/ci-workspace-setup';
    coverageRestore.with = {
      cache_mode: 'restore',
      cache_path: 'apps/web/.next/cache/turbopack',
      cache_key:
        "${{ runner.os }}-next-build-web-v1-${{ hashFiles('pnpm-lock.yaml', 'apps/web/package.json', 'apps/web/next.config.js') }}-${{ steps.next-build-cache-hour.outputs.hour }}",
      cache_restore_keys:
        "${{ runner.os }}-next-build-web-v1-${{ hashFiles('pnpm-lock.yaml', 'apps/web/package.json', 'apps/web/next.config.js') }}-\n${{ runner.os }}-next-build-web-v1-\n",
    };
  }
  const migration = jobs.migration.steps;
  if (!migration.some(step => step.id === 'migration-scope')) {
    const reuseGate = "steps.reuse.outputs.reuse != 'true'";
    const scopeGate = `${reuseGate} && steps.migration-scope.outputs.applicable == 'true'`;
    const setup = migration.findIndex(
      step => step.uses === './.github/actions/setup-node-pnpm'
    );
    assert.ok(setup >= 0);
    migration.splice(setup, 0, {
      name: 'Select migration-affecting diff',
      id: 'migration-scope',
      if: reuseGate,
      env: { BASE_REF: '${{ github.base_ref }}' },
      run: [
        'set -euo pipefail',
        'base_sha="$(git merge-base "refs/remotes/origin/$BASE_REF" HEAD)"',
        'changed="$(git diff --name-only "$base_sha" HEAD -- apps/web/drizzle apps/web/scripts/check-migrations.sh apps/web/scripts/validate-migrations.sh apps/web/scripts/online-index-migrate.ts)"',
        'echo "base=$base_sha" >> "$GITHUB_OUTPUT"',
        'if [[ -n "$changed" ]]; then',
        '  echo \'applicable=true\' >> "$GITHUB_OUTPUT"',
        'else',
        "  echo 'No migration surface changed; non-applicable receipt recorded.'",
        'fi',
        '',
      ].join('\n'),
    });
    migration[setup + 1] = {
      ...migration[setup + 1],
      name: 'Setup Node.js and pnpm for migration checks',
    };
    const validate = migration.find(
      step => step.name === 'Validate changed migration surfaces'
    );
    const cache = migration.find(step => step.name === restoreName);
    const lint = migration.find(
      step => step.name === 'Lint added or changed migration SQL'
    );
    assert.ok(validate?.run && cache && lint);
    for (const step of [migration[setup + 1], validate, cache, lint]) {
      step.if = scopeGate;
    }
    const validateFrom = validate.run.indexOf('cd apps/web');
    assert.ok(validateFrom > 0);
    validate.run = `set -euo pipefail\n${validate.run.slice(validateFrom)}`;
    lint.env = {
      ...lint.env,
      BASE_SHA: '${{ steps.migration-scope.outputs.base }}',
    };
    lint.run =
      'set -euo pipefail\nnode scripts/db/lint-changed-migrations.mjs --base "$BASE_SHA"\n';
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

  // Older branches lack the script: older-branch-step.contract.test.mjs.
  const packaging = {
    name: 'Verify Vercel build sources and relocated standalone boot',
    if: "steps.reuse.outputs.reuse != 'true' && matrix.shard == '1/8'",
    env: { BASE_SHA: '${{ steps.scope.outputs.base }}' },
    run: `script=scripts/ci/check-vercel-build-inputs.sh
if [ ! -e "$script" ] && ! git cat-file -e "$BASE_SHA:$script" 2>/dev/null; then
  echo "::notice::This branch is older than $script; nothing to check here."
  exit 0
fi
bash "$script"
`,
  };
  const existing = unitSteps.findIndex(step => step.name === packaging.name);
  if (existing >= 0) unitSteps[existing] = packaging;
  else if (unitWeb) unitSteps.splice(unitSteps.indexOf(unitWeb), 0, packaging);

  return expected;
}
