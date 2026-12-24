import assert from 'node:assert/strict';
import {
  assertTrustedAntiSlopSteps,
  BRAND_STEP,
  DOCS_FIRST_STEP as DOCS_FIRST,
} from './source-validation-anti-slop-steps.test-support.mjs';
import { normalizeFirstAttemptEventBase } from './source-validation-control-lean.test-support.mjs';
import { withRouteJsAttribution } from './source-validation-coverage-migration.test-support.mjs';
import { normalizeFleetEvidenceLookupFailure } from './source-validation-fleet-evidence-lookup.test-support.mjs';
import { withLockfileSourceProof } from './source-validation-lockfile-proof.test-support.mjs';
import {
  BASE_PROOF,
  CHECKOUT_UNIT,
  DISK_READ_GUARD,
  FETCH_HEAD,
  MQ_PARITY_SCOPE,
  MQ_PARITY_TOOLS,
  PREPARE_MERGED,
  PRESERVE_MERGED,
  PRODUCT_SCREENSHOTS,
  QUEUE_TWIN_STEPS,
  REMAINING_TWIN,
  SCRIPTS_TYPECHECK_TWIN,
  SETUP_MERGED_BROWSERS,
  SETUP_MERGED_DEPS,
  SETUP_NODE,
  SETUP_PLAYWRIGHT,
  SETUP_PLAYWRIGHT_AFTER_UNITS,
  SETUP_PLAYWRIGHT_BEFORE_CONTRACTS,
  TWIN_TSC_HOUR,
  TWIN_TSC_RESTORE,
  TYPECHECK_TWIN,
  UNIT_FLAKY_UPLOAD,
  UNIT_QUARANTINE,
  UNIT_WEB,
  WEB_RUNNER_GATE,
} from './source-validation-migration-constants.test-support.mjs';
import { normalizeParallelMigration } from './source-validation-parallel-migration.test-support.mjs';
import { normalizeReadyWidening } from './source-validation-ready-widening.test-support.mjs';
import {
  assertReferencePackStep,
  REFERENCE_PACK_STEP,
} from './source-validation-reference-pack.test-support.mjs';
import {
  assertScriptsTypecheckTwinRemoved,
  isScriptsTypecheckTwinRemoval,
  normalizeAffLeanSetupNodeWith,
  normalizeControlLeanSetupNodeWith,
  normalizeLatePlaywrightWebGate,
  normalizeScriptsWebScopeStep,
  rewriteUnitSetupReuseGate,
} from './source-validation-scripts-web-scope.test-support.mjs';
import { normalizeSecurityMigration } from './source-validation-security-migration.test-support.mjs';
import {
  assertSourceGenerationPreserve,
  normalizeSourceGenerationStep,
  PRESERVE_SOURCE_GENERATION,
  RESTORE_SOURCE_GENERATION,
} from './source-validation-source-generation.test-support.mjs';
import {
  ensureMergedReuseGate,
  isPlaywrightWarmMovedToContracts,
  normalizeDiskReadStep,
  normalizeReuseStep,
  normalizeWebPartition,
  withVitestBudget,
} from './source-validation-unit-step-normalize.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Job} Job */
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
/**
 * Owned MQ parity twins may also provision Node. Strip those clauses so
 * deepEqual still pins the rest of the Setup Node step against origin/main.
 * @param {Step} step
 * @param {{ requireTypecheck?: boolean, requireRemaining?: boolean, requireCi28?: boolean, requireScriptsWebCut?: boolean }} [opts]
 */
function normalizeSetupNodeStep(step, opts = {}) {
  if (step?.name !== SETUP_NODE && step?.name !== SETUP_PLAYWRIGHT) return step;
  let ifExpr = rewriteUnitSetupReuseGate(String(step.if ?? ''));
  if (opts.requireCi28) {
    assert.match(ifExpr, /^steps\.reuse\.outputs\.reuse != 'true'/);
  }
  /** @type {Step} */
  let next = { ...step, if: ifExpr };
  if (step.name === SETUP_NODE) {
    assert.match(ifExpr, /steps\.scope\.outputs\.web == 'true'/);
    if (opts.requireTypecheck) {
      assert.match(ifExpr, /steps\.mq-parity\.outputs\.typecheck == 'true'/);
    }
    if (opts.requireRemaining) {
      assert.match(ifExpr, /steps\.mq-parity\.outputs\.remaining == 'true'/);
    }
    ifExpr = ifExpr
      .replace(/\s*\|\|\s*steps\.mq-parity\.outputs\.typecheck == 'true'/, '')
      .replace(/steps\.mq-parity\.outputs\.typecheck == 'true'\s*\|\|\s*/, '')
      .replace(/\s*\|\|\s*steps\.mq-parity\.outputs\.remaining == 'true'/, '')
      .replace(/steps\.mq-parity\.outputs\.remaining == 'true'\s*\|\|\s*/, '');
    next = normalizeAffLeanSetupNodeWith({ ...next, if: ifExpr }, opts);
  }
  return next;
}
/**
 * CI-28: drop the unit 4/4 exception that kept checkout/fetch/guards live on
 * metadata reuse. Transform baseline forms to the gated shape for deepEqual.
 * @param {Step} step
 * @param {{ requireCi28?: boolean }} [opts]
 */
function normalizeUnit4x4ReuseGate(step, opts = {}) {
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

/** @param {Job} job @param {{ requireTypecheck?: boolean, requireRemaining?: boolean, requireCi28?: boolean, requireScriptsWebCut?: boolean }} [opts] */
function normalizeUnitJob(job, opts = {}) {
  return {
    ...job,
    steps: job.steps
      .filter(step => step.name !== BASE_PROOF)
      .map(step => {
        let next = normalizeWebPartition(normalizeReuseStep(step, opts));
        next = normalizeUnit4x4ReuseGate(next, opts);
        next = normalizeScriptsWebScopeStep(next, opts);
        if (next.name === DISK_READ_GUARD) {
          const gatedIf = String(next.if ?? '');
          next = { ...normalizeDiskReadStep(next), if: gatedIf };
          if (opts.requireCi28) {
            assert.match(gatedIf, /steps\.reuse\.outputs\.reuse != 'true'/);
          }
          return next;
        }
        if (next.name === SETUP_NODE || next.name === SETUP_PLAYWRIGHT) {
          return normalizeSetupNodeStep(next, opts);
        }
        return normalizeSourceGenerationStep(next);
      }),
  };
}

/** @param {Job} job @param {{ requireCi28?: boolean, requireControlLeanSetup?: boolean }} [opts] */
const DESKTOP_BUNDLE_BUDGET = 'Check desktop bundle budget';

function normalizeDesktopBundleSelection(step) {
  if (
    step?.name !== 'Classify product lanes with the trusted base classifier' ||
    step.id !== 'product-lanes'
  )
    return step;
  const run = String(step.run ?? '');
  assert.match(run, /--github-output "\$lane_dir\/github-output\.txt"/);
  assert.match(run, /grep -q '\^run_macos=' "\$lane_dir\/github-output\.txt"/);
  const restored = run
    .replace(
      '"$lane_dir/receipt.json" \\\n  --github-output "$lane_dir/github-output.txt"',
      '"$lane_dir/receipt.json"'
    )
    .replace(
      '\n# A missing run_macos bit must not read as "do not check the bundle".\ngrep -q \'^run_macos=\' "$lane_dir/github-output.txt"\nif [[ -n "${GITHUB_OUTPUT:-}" ]]; then\n  cat "$lane_dir/github-output.txt" >> "$GITHUB_OUTPUT"\nfi',
      ''
    );
  assert.doesNotMatch(restored, /github-output|run_macos/);
  const { id: _id, ...rest } = step;
  return { ...rest, run: restored };
}

function normalizeSourceJob(job, opts = {}) {
  return {
    ...job,
    steps: job.steps?.map(step =>
      normalizeDesktopBundleSelection(
        normalizeControlLeanSetupNodeWith(normalizeReuseStep(step, opts), opts)
      )
    ),
  };
}

/** Exact preservation of existing jobs, with only validated owned additions.
 * @param {Workflow} current
 * @param {Workflow} baseline
 */
export function assertOriginalJobsRetained(current, baseline) {
  current = normalizeSecurityMigration(current, baseline);
  current = normalizeParallelMigration(current, {
    requireSourcePrepartition: true,
    requireSplitSourceLanes: true,
    requireContractParallelism: true,
    requireAffTipPack: true,
    requireHeadRefRetry: true,
  });
  baseline = normalizeParallelMigration(withRouteJsAttribution(baseline));
  withLockfileSourceProof(baseline.jobs.deterministic.steps);
  const linear = 'Require a Linear issue reference from trusted base';
  const extension = 'Verify changed Chrome extension';
  const hermeticity = 'Guard script tests against ambient GitHub inputs';
  const deterministicSteps = new Set([
    linear,
    extension,
    hermeticity,
    BRAND_STEP,
    'Run deterministic brand safety scan',
    'Set up Python for brand safety',
    REFERENCE_PACK_STEP,
    DOCS_FIRST,
    'Agent first-attempt invariants (advisory)',
    DESKTOP_BUNDLE_BUDGET,
  ]);
  assertReferencePackStep(current.jobs.deterministic);
  const hermeticityStep = current.jobs.deterministic.steps?.find(
    step => step.name === hermeticity
  );
  assert.equal(
    hermeticityStep?.if,
    "(matrix.lane == 'types') && (steps.reuse.outputs.reuse != 'true')"
  );
  assert.notEqual(hermeticityStep?.['continue-on-error'], true);
  assert.equal(
    hermeticityStep?.env?.SOURCE_EVENT_BASE,
    '${{ github.event.pull_request.base.sha }}'
  );
  assert.match(
    hermeticityStep?.run ?? '',
    /node scripts\/ci-test-hermeticity\.mjs --base "\$SOURCE_EVENT_BASE"/
  );
  const bundleBudget = current.jobs.deterministic.steps?.find(
    step => step.name === DESKTOP_BUNDLE_BUDGET
  );
  assert.equal(
    bundleBudget?.if,
    "matrix.lane == 'types' && steps.product-lanes.outputs.run_macos == 'true'"
  );
  assert.equal(
    bundleBudget?.run,
    'pnpm --filter @jovie/desktop run test:bundle-size'
  );
  assert.notEqual(bundleBudget?.['continue-on-error'], true);
  const owned = new Set([
    ...deterministicSteps,
    MQ_PARITY_TOOLS,
    MQ_PARITY_SCOPE,
    TYPECHECK_TWIN,
    REMAINING_TWIN,
    ...QUEUE_TWIN_STEPS,
    SCRIPTS_TYPECHECK_TWIN,
    TWIN_TSC_HOUR,
    TWIN_TSC_RESTORE,
    UNIT_FLAKY_UPLOAD,
    PRODUCT_SCREENSHOTS,
    SETUP_PLAYWRIGHT_AFTER_UNITS,
    SETUP_PLAYWRIGHT_BEFORE_CONTRACTS,
    PRESERVE_SOURCE_GENERATION,
    RESTORE_SOURCE_GENERATION,
  ]);
  const strip = job => ({
    ...job,
    steps: job.steps?.filter(step => !owned.has(step.name)),
  });
  // A called lane PR Ready needs (visual, 2026-11-29) may join the jobs.
  const added = new Set(['cancel-superseded', 'visual']);
  const keep = id => !added.has(id) || id in baseline.jobs;
  assert.deepEqual(
    Object.keys(current.jobs).filter(keep),
    Object.keys(baseline.jobs).filter(keep)
  );
  for (const [id, job] of Object.entries(baseline.jobs)) {
    // Added called lanes (e.g. visual) have no baseline steps to compare.
    if (added.has(id)) continue;
    const actual =
      id === 'ready'
        ? normalizeFleetEvidenceLookupFailure(
            normalizeReadyWidening(current.jobs[id], job, keep),
            job
          )
        : current.jobs[id];
    const left =
      id === 'unit'
        ? normalizeUnitJob(actual, {
            requireTypecheck: true,
            requireRemaining: true,
            requireCi28: true,
            requireScriptsWebCut: true,
          })
        : normalizeSourceJob(actual, { requireCi28: true });
    const right =
      id === 'unit'
        ? normalizeUnitJob(withVitestBudget(job))
        : normalizeSourceJob(job);
    assert.deepEqual(strip(left), strip(right), id);
    for (const name of owned) {
      const added = (actual.steps ?? []).filter(step => step.name === name);
      const kept = (job.steps ?? []).filter(step => step.name === name);
      const firstLanding =
        ((id === 'deterministic' && deterministicSteps.has(name)) ||
          (id === 'unit' &&
            (name === MQ_PARITY_TOOLS ||
              name === MQ_PARITY_SCOPE ||
              name === TYPECHECK_TWIN ||
              name === REMAINING_TWIN ||
              QUEUE_TWIN_STEPS.includes(name) ||
              name === TWIN_TSC_HOUR ||
              name === TWIN_TSC_RESTORE ||
              name === UNIT_FLAKY_UPLOAD ||
              name === SETUP_PLAYWRIGHT_AFTER_UNITS ||
              name === SETUP_PLAYWRIGHT_BEFORE_CONTRACTS ||
              name === PRESERVE_SOURCE_GENERATION ||
              name === RESTORE_SOURCE_GENERATION)) ||
          (id === 'coverage' && name === PRODUCT_SCREENSHOTS)) &&
        !kept.length &&
        added.length === 1;
      const intentionalRemoval = isScriptsTypecheckTwinRemoval(
        id,
        name,
        kept.length,
        added.length
      );
      const playwrightWarmMovedToContracts = isPlaywrightWarmMovedToContracts(
        id,
        name,
        kept.length,
        added.length,
        actual.steps ?? []
      );
      assert.ok(
        kept.length === added.length ||
          firstLanding ||
          intentionalRemoval ||
          playwrightWarmMovedToContracts,
        `${id}: ${name}`
      );
      if (
        !kept.length ||
        name === PRODUCT_SCREENSHOTS ||
        intentionalRemoval ||
        playwrightWarmMovedToContracts
      )
        continue;
      // Tools stub may grow twin keys without rewriting the rest of the step.
      if (name === MQ_PARITY_TOOLS && id === 'unit') {
        assert.equal(added[0]?.id, 'mq-parity-tools');
        assert.equal(added[0]?.if, kept[0]?.if);
        assert.deepEqual(added[0]?.env, kept[0]?.env);
        assert.match(String(added[0]?.run), /mq-parity-scope\.mjs/);
        assert.match(String(added[0]?.run), /typecheck=false/);
        assert.match(String(added[0]?.run), /remaining=false/);
        continue;
      }
      if (name === REMAINING_TWIN && id === 'unit') {
        const env = { ...added[0].env };
        delete env.CI_FAST_SKIP_LANE_IDS;
        const original = { ...kept[0].env };
        delete original.CI_FAST_SKIP_LANE_IDS;
        assert.deepEqual({ ...added[0], env }, { ...kept[0], env: original });
        continue;
      }
      // Late PW warm gains web=true; compare after normalizing if.
      if (name === SETUP_PLAYWRIGHT_AFTER_UNITS && id === 'unit') {
        assert.deepEqual(
          added.map(step =>
            normalizeLatePlaywrightWebGate(step, { requireScriptsWebCut: true })
          ),
          kept.map(step => normalizeLatePlaywrightWebGate(step)),
          `${id}: ${name}`
        );
        continue;
      }
      assert.deepEqual(
        added.map(normalizeSourceGenerationStep).map(normalizeWebPartition),
        kept
          .map(normalizeFirstAttemptEventBase)
          .map(normalizeSourceGenerationStep)
          .map(normalizeWebPartition),
        `${id}: ${name}`
      );
    }
  }

  const unitSteps = current.jobs.unit.steps;
  assertSourceGenerationPreserve(unitSteps);
  const web = unitSteps.find(step => step.name === UNIT_WEB);
  assert.ok(web?.if?.includes(WEB_RUNNER_GATE));
  assert.equal(
    unitSteps.find(step => step.name === UNIT_QUARANTINE)?.if,
    web?.if
  );
  assert.equal(web?.env?.UNIT_RUNNER, '${{ matrix.shard }}');
  assert.ok(web?.run?.includes('--shard="${UNIT_RUNNER%/*}/3"'));
  const receipt = unitSteps.find(step => step.name === BASE_PROOF);
  assert.ok(receipt);
  assert.ok(
    unitSteps.indexOf(receipt) >
      unitSteps.findIndex(step => step.id === 'source_guard_proof')
  );
  assert.equal(
    receipt.if,
    "matrix.shard == '4/4' && (steps.reuse.outputs.reuse == 'true' || (steps.source_guard_merge.outputs.prepared == 'true' && steps.source_guard_merge.outputs.trusted_ref == github.event.pull_request.base.sha))"
  );
  assert.deepEqual(receipt.env, {
    TRUSTED_BASE: '${{ github.event.pull_request.base.sha }}',
  });
  assert.ok(receipt.run?.includes('[[ "$TRUSTED_BASE" =~ ^[0-9a-f]{40}$ ]]'));

  const tools = unitSteps.find(step => step.name === MQ_PARITY_TOOLS);
  assert.equal(tools?.id, 'mq-parity-tools');
  assert.equal(tools?.if, "steps.reuse.outputs.reuse != 'true'");
  assert.match(String(tools?.run), /mq-parity-scope\.mjs/);
  const scope = unitSteps.find(step => step.name === MQ_PARITY_SCOPE);
  assert.equal(scope?.id, 'mq-parity');
  assert.equal(scope?.if, "steps.reuse.outputs.reuse != 'true'");
  assert.match(String(scope?.run), /mq-parity-scope\.mjs/);
  const twin = unitSteps.find(step => step.name === TYPECHECK_TWIN);
  assert.equal(twin?.run, 'node scripts/ci-fast-lanes.mjs');
  assert.equal(twin?.env?.CI_FAST_LANE_GROUP, 'typecheck');
  assert.match(
    String(twin?.if),
    /steps\.mq-parity\.outputs\.typecheck == 'true'/
  );
  assert.match(String(twin?.if), /matrix\.shard == '2\/4'/);
  const remaining = unitSteps.find(step => step.name === REMAINING_TWIN);
  assert.equal(remaining?.run, 'node scripts/ci-fast-lanes.mjs');
  assert.equal(remaining?.env?.CI_FAST_LANE_GROUP, 'remaining');
  assert.equal(remaining?.env?.CI_FAST_SKIP_STRUCTURAL, 'true');
  assert.equal(remaining?.env?.CI_FAST_SKIP_LANE_IDS, 'source-guards');
  assert.match(
    String(remaining?.if),
    /steps\.mq-parity\.outputs\.remaining == 'true'/
  );
  assert.match(String(remaining?.if), /matrix\.shard == '1\/4'/);
  assertScriptsTypecheckTwinRemoved(unitSteps);
  // Twin tsc warm: read-only restore of main-scoped buildinfo, before twin.
  const restore = unitSteps.find(step => step.name === TWIN_TSC_RESTORE);
  if (restore) {
    const hour = unitSteps.find(step => step.name === TWIN_TSC_HOUR);
    assert.equal(hour?.id, 'parity-tsc-cache-hour');
    assert.equal(hour?.if, twin?.if);
    assert.equal(restore.if, twin?.if);
    assert.match(String(restore.uses), /^actions\/cache\/restore@[a-f0-9]{40}/);
    assert.equal(restore.with?.path, 'apps/web/.cache/tsbuildinfo*');
    assert.match(String(restore.with?.key), /^jovie-web-tsbuildinfo-v2-/);
    assert.equal(restore['continue-on-error'], undefined);
    assert.ok(
      unitSteps.indexOf(hour) < unitSteps.indexOf(restore) &&
        unitSteps.indexOf(restore) < unitSteps.indexOf(twin),
      'parity tsc restore must run before the typecheck twin'
    );
  }
  // Observability-only flaky upload (JOV-12621): never blocks Ready.
  const flaky = unitSteps.find(step => step.name === UNIT_FLAKY_UPLOAD);
  if (flaky) {
    assert.match(String(flaky.uses), /^actions\/upload-artifact@[a-f0-9]{40}/);
    assert.equal(flaky.with?.path, 'apps/web/test-report.*.flaky.json');
    assert.equal(flaky.with?.['if-no-files-found'], 'ignore');
    assert.match(String(flaky.with?.name), /^unit-flaky-/);
    assert.equal(flaky['continue-on-error'], undefined);
    assert.ok(flaky.if?.includes(WEB_RUNNER_GATE));
    assert.match(String(flaky.if), /steps\.reuse\.outputs\.reuse != 'true'/);
  }

  const coverageSteps = current.jobs.coverage.steps;
  const pull = coverageSteps.findIndex(s => s.name === PRODUCT_SCREENSHOTS);
  if (pull !== -1) {
    const build = coverageSteps[pull + 1];
    assert.equal(build?.name, 'Build exact PR head');
    assert.equal(coverageSteps[pull].uses, './.github/actions/lfs-pull');
    assert.deepEqual(coverageSteps[pull].with, {
      include: 'apps/web/screenshot-catalog/current/*.png,apps/web/public/**',
      cache: 'restore',
    });
    assert.equal(coverageSteps[pull].if, build?.if);
  }

  const steps = current.jobs.deterministic.steps;
  assert.deepEqual(
    steps.filter(step => step.name === extension),
    [
      {
        name: extension,
        if: "(matrix.lane == 'lint') && (steps.reuse.outputs.reuse != 'true')",
        shell: 'bash',
        env: { BASE_REF: '${{ github.base_ref }}' },
        run: [
          'set -euo pipefail',
          'base_sha="$(git merge-base "origin/$BASE_REF" HEAD)"',
          'changed="$(git diff --name-only --no-renames "$base_sha" HEAD -- apps/extension/ packages/extension-contracts/)"',
          'if [[ -z "$changed" ]]; then exit 0; fi',
          'pnpm --filter @jovie/extension-contracts typecheck',
          'pnpm --filter @jovie/extension typecheck',
          'pnpm --filter @jovie/extension lint',
          'pnpm --filter @jovie/extension build',
          'pnpm --filter @jovie/extension test',
          '',
        ].join('\n'),
      },
    ]
  );
  const linearStep = steps.find(step => step.name === linear);
  assert.equal(linearStep.shell, 'bash');
  assert.match(linearStep.run, /linear-reference-requirement\.mjs/);
  assert.match(linearStep.env.LINEAR_API_KEY, /secrets\.LINEAR_API_KEY/);
  assert.equal(linearStep['continue-on-error'], undefined);
  assertTrustedAntiSlopSteps(steps);
  assert.equal(
    current.jobs['cancel-superseded']['runs-on'],
    baseline.jobs.deterministic['runs-on']
  );
  assert.deepEqual(current.permissions, baseline.permissions);
  assert.deepEqual(current.on, baseline.on);
}
