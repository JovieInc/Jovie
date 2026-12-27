import assert from 'node:assert/strict';
import {
  BASE_PROOF,
  MQ_PARITY_SCOPE,
  MQ_PARITY_TOOLS,
  REMAINING_TWIN,
  STORYBOOK_PR_STEPS,
  TWIN_TSC_HOUR,
  TWIN_TSC_RESTORE,
  TYPECHECK_TWIN,
  UNIT_FLAKY_UPLOAD,
  UNIT_QUARANTINE,
  UNIT_WEB,
  WEB_RUNNER_GATE,
} from './source-validation-migration-constants.test-support.mjs';
import { assertScriptsTypecheckTwinRemoved } from './source-validation-scripts-web-scope.test-support.mjs';
import { assertSourceGenerationPreserve } from './source-validation-source-generation.test-support.mjs';

/**
 * Owned unit-lane steps the exact baseline comparison leaves out.
 * @param {import('./source-validation-migration-constants.test-support.mjs').Step[]} unitSteps
 */
export function assertUnitLaneSteps(unitSteps) {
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
}

/**
 * The Storybook spec selector runs from the trusted base (JOV-18056). Only its
 * script may differ from the baseline; every other field stays the same.
 * Returns false for any other step, which keeps its exact comparison.
 */
export function storybookSelectorRetained(id, name, added, kept) {
  if (id !== 'a11y' || name !== STORYBOOK_PR_STEPS[0]) return false;
  const { run, ...rest } = added ?? {};
  const { run: _baseRun, ...baseRest } = kept ?? {};
  assert.deepEqual(rest, baseRest, `${id}: ${name}`);
  assert.match(String(run), /cp "\$base_selector" "\$selector"/);
  assert.match(String(run), /trap 'rm -f "\$selector"' EXIT/);
  return true;
}
