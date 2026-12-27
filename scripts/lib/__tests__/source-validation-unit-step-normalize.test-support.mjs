import assert from 'node:assert/strict';
import {
  CHECKOUT_UNIT,
  DISK_READ_GUARD,
  FETCH_HEAD,
  PREPARE_MERGED,
  PRESERVE_MERGED,
  REUSE_STEP,
  SETUP_MERGED_BROWSERS,
  SETUP_MERGED_DEPS,
  SETUP_PLAYWRIGHT_AFTER_UNITS,
  SETUP_PLAYWRIGHT_BEFORE_CONTRACTS,
  UNIT_FLAKY_UPLOAD,
  UNIT_QUARANTINE,
  UNIT_WEB,
  WEB_RUNNER_GATE,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */

/** @param {Step} step */
export function normalizeWebPartition(step) {
  if (![UNIT_WEB, UNIT_FLAKY_UPLOAD, UNIT_QUARANTINE].includes(step.name))
    return step;
  const ifExpr = String(step.if ?? '').replace(WEB_RUNNER_GATE, '');
  if (step.name !== UNIT_WEB) return { ...step, if: ifExpr };
  const env = { ...step.env };
  delete env.UNIT_RUNNER;
  const run = String(step.run).replace(
    '--shard="${UNIT_RUNNER%/*}/3"',
    '--shard=${{ matrix.shard }}'
  );
  return { ...step, if: ifExpr, env, run };
}

/** @param {Step} step */
function budgetStep(step) {
  if (step.name !== UNIT_WEB) return step;
  const run = String(step.run)
    .replace(
      'export NODE_OPTIONS="--max-old-space-size=3072"',
      [
        'budget=$(node scripts/lib/ci-vitest-heap.mjs "$(nproc)")',
        'read -r workers heap <<< "$budget"',
        'export NODE_OPTIONS="--max-old-space-size=$heap"',
      ].join('\n')
    )
    .replace('--maxWorkers="$(nproc)"', '--maxWorkers="$workers"')
    .replace('--pool=forks --maxWorkers=', '--maxWorkers=')
    .replace(
      '# Same fast config, pool and quarantine as the merge-group shards;',
      [
        '# Job-wide high-water mark includes the coordinator and native memory.',
        'if [[ -r /sys/fs/cgroup/memory.peak ]]; then',
        '  trap \'echo "Unit job peak bytes: $(cat /sys/fs/cgroup/memory.peak), limit: $(cat /sys/fs/cgroup/memory.max)"\' EXIT',
        'fi',
        '# Same fast config, project pools and quarantine as the merge-group shards;',
      ].join('\n')
    );
  return { ...step, run };
}

/** @param {import('./source-validation-migration-constants.test-support.mjs').Job} job */
export function withVitestBudget(job) {
  return { ...job, steps: job.steps.map(budgetStep) };
}

/** Normalize pooled disk-read migration for unit job deepEqual. @param {Step} step */
export function normalizeDiskReadStep(step) {
  if (!step?.run?.includes('SOURCE_GUARD_MODULE')) return step;
  assert.match(step.run, /selectSourceGuards/);
  assert.match(step.run, /listAllChangedFiles/);
  if (step.run.includes('runSourceGuards')) {
    assert.match(step.run, /ci-source-guard-pool\.mjs/);
    assert.match(step.run, /process\.exitCode\s*=\s*code/);
  } else {
    assert.match(step.run, /spawnSync\(guard\.command/);
    assert.match(step.run, /process\.exitCode\s*=\s*exitCode/);
  }
  return {
    ...step,
    run: 'SOURCE_GUARDS_NORMALIZED',
    env: Object.fromEntries(
      Object.entries(step.env ?? {}).filter(
        ([key]) => key !== 'SOURCE_GUARD_CONCURRENCY'
      )
    ),
  };
}

/**
 * CI-28: metadata reuse also requires a successful unit 4/4 job on the proof run.
 * @param {Step} step
 * @param {{ requireCi28?: boolean }} [opts]
 */
export function normalizeReuseStep(step, opts = {}) {
  if (step?.id !== 'reuse' && step?.name !== REUSE_STEP) return step;
  const run = String(step.run ?? '');
  assert.match(run, /head_sha=\$HEAD_SHA&event=pull_request&status=completed/);
  assert.match(run, /\.conclusion == "success"/);
  if (opts.requireCi28 || /Affected Unit Tests \(4\/4\)/.test(run)) {
    assert.match(run, /Affected Unit Tests \(4\/4\)/);
    assert.match(run, /api-client\/cli\.ts/);
    if (opts.requireCi28) {
      assert.match(run, /Bind merged guard proof to base \$BASE_SHA/);
      assert.match(run, /git -C .* ls-remote --exit-code origin/);
      assert.match(run, /"\$live_base" == "\$BASE_SHA"/);
      assert.deepEqual(step.env, {
        ...step.env,
        BASE_REF: '${{ github.base_ref }}',
        BASE_SHA: '${{ github.event.pull_request.base.sha }}',
        REQUIRE_LIVE_BASE:
          "${{ github.job == 'unit' && contains(toJSON(matrix), '\"4/4\"') }}",
      });
    }
  } else {
    assert.match(run, /reuse=true/);
  }
  const env = { ...step.env };
  delete env.BASE_REF;
  delete env.BASE_SHA;
  delete env.REQUIRE_LIVE_BASE;
  return { ...step, env, run: 'PROOF_REUSE_NORMALIZED' };
}

/** @param {string} ifExpr */
export function ensureMergedReuseGate(ifExpr) {
  if (ifExpr.includes("steps.reuse.outputs.reuse != 'true'")) return ifExpr;
  if (ifExpr === "matrix.shard == '4/4'") {
    return "matrix.shard == '4/4' && steps.reuse.outputs.reuse != 'true'";
  }
  if (ifExpr.startsWith("matrix.shard == '4/4' && ")) {
    return ifExpr.replace(
      "matrix.shard == '4/4' && ",
      "matrix.shard == '4/4' && steps.reuse.outputs.reuse != 'true' && "
    );
  }
  return ifExpr;
}

/**
 * @param {string} id
 * @param {string} name
 * @param {number} keptLength
 * @param {number} addedLength
 * @param {Step[]} steps
 */
export function isPlaywrightWarmMovedToContracts(
  id,
  name,
  keptLength,
  addedLength,
  steps
) {
  return (
    name === SETUP_PLAYWRIGHT_AFTER_UNITS &&
    id === 'unit' &&
    keptLength === 1 &&
    addedLength === 0 &&
    steps.some(step => step.name === SETUP_PLAYWRIGHT_BEFORE_CONTRACTS)
  );
}

/**
 * CI-28: drop the unit 4/4 exception that kept checkout/fetch/guards live on
 * metadata reuse. Transform baseline forms to the gated shape for deepEqual.
 * @param {Step} step
 * @param {{ requireCi28?: boolean }} [opts]
 */
export function normalizeUnit4x4ReuseGate(step, opts = {}) {
  const name = step?.name;
  let ifExpr = String(step.if ?? '');
  if (name === CHECKOUT_UNIT || name === FETCH_HEAD) {
    if (!ifExpr.includes("matrix.shard == '4/4'") && !opts.requireCi28) {
      return step;
    }
    ifExpr = ifExpr
      .replace(/\s*\|\|\s*matrix\.shard == '4\/4'/, '')
      .replace(/matrix\.shard == '4\/4'\s*\|\|\s*/, '');
    if (opts.requireCi28) {
      assert.equal(ifExpr, "steps.reuse.outputs.reuse != 'true'");
    }
    return { ...step, if: ifExpr };
  }
  if (
    name === PREPARE_MERGED ||
    name === PRESERVE_MERGED ||
    name === SETUP_MERGED_DEPS ||
    name === SETUP_MERGED_BROWSERS ||
    name === DISK_READ_GUARD
  ) {
    ifExpr = ensureMergedReuseGate(ifExpr);
    if (opts.requireCi28) {
      assert.match(ifExpr, /matrix\.shard == '4\/4'/);
      assert.match(ifExpr, /steps\.reuse\.outputs\.reuse != 'true'/);
    }
    return { ...step, if: ifExpr };
  }
  return step;
}
