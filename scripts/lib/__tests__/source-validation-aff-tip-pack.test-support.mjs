import assert from 'node:assert/strict';
import {
  CHECKOUT_UNIT,
  FETCH_HEAD,
  GUARD_ROLE,
  NOT_REUSED,
  SETUP_NODE,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */
/** @typedef {{ steps: Step[] }} UnitJob */

export const AFF_POST_RESTORE_FETCH =
  'Fetch Aff tip and base history after restore';

/** CI-104 guard-unit + CI-108 typecheck tip-pack / restore-first. */
const AFF_TIP_LEAN =
  "(matrix.role == 'guard-unit' || matrix.role == 'source-contracts' || matrix.parity_group == 'typecheck')";
const AFF_TIP_FILTER =
  "${{ matrix.role != 'guard-unit' && matrix.role != 'source-contracts' && matrix.parity_group != 'typecheck' && 'blob:none' || '' }}";
const AFF_PRE_FETCH_IF = `${NOT_REUSED} && matrix.role != 'guard-unit' && matrix.role != 'source-contracts' && matrix.parity_group != 'typecheck'`;
const AFF_POST_FETCH_IF = `${NOT_REUSED} && ${AFF_TIP_LEAN}`;
const AFF_EARLY_SETUP_IF = `${NOT_REUSED} && ${AFF_TIP_LEAN}`;
const AFF_LATE_SETUP_IF = `${NOT_REUSED} && ((matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
/** Pre-CI-108 late setup still gated typecheck after mq-parity. */
const LEGACY_LATE_WITH_TYPECHECK = `${NOT_REUSED} && ((matrix.parity_group == 'typecheck' && steps.mq-parity.outputs.typecheck == 'true') || (matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
const LEGACY_COMBINED_SETUP_IF = `${NOT_REUSED} && (${GUARD_ROLE} || (matrix.parity_group == 'typecheck' && steps.mq-parity.outputs.typecheck == 'true') || (matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
/** CI-104-only tip filter (guard-unit alone) — dual-accept while normalizing. */
const LEGACY_GUARD_ONLY_FILTER =
  "${{ matrix.role != 'guard-unit' && 'blob:none' || '' }}";
const LEGACY_GUARD_TYPECHECK_FILTER =
  "${{ matrix.role != 'guard-unit' && matrix.parity_group != 'typecheck' && 'blob:none' || '' }}";
const LEGACY_GUARD_ONLY_PRE = `${NOT_REUSED} && matrix.role != 'guard-unit'`;
const LEGACY_GUARD_TYPECHECK_PRE = `${NOT_REUSED} && matrix.role != 'guard-unit' && matrix.parity_group != 'typecheck'`;
const LEGACY_GUARD_ONLY_POST = `${NOT_REUSED} && ${GUARD_ROLE}`;
/** CI-108: typecheck shared Aff tip restore before source-contracts lane split. */
const LEGACY_GUARD_TYPECHECK_POST = `${NOT_REUSED} && (matrix.role == 'guard-unit' || matrix.parity_group == 'typecheck')`;
const LEGACY_GUARD_TYPECHECK_EARLY = LEGACY_GUARD_TYPECHECK_POST;
const LEGACY_GUARD_ONLY_EARLY = `${NOT_REUSED} && ${GUARD_ROLE}`;

/**
 * CI-104/CI-108 / JOV-16231: strip Aff tip-pack + restore-first forms so live
 * unit and origin/main baselines deepequal. residual / admission hard-require.
 * Run body may already be pinned-base-normalized (short unshallow) before this
 * runs inside normalizeParallelMigration.
 * @param {UnitJob} unit
 * @param {{ requireAffTipPack?: boolean }} [opts]
 */
export function normalizeAffTipPackSetup(unit, opts = {}) {
  const tipCheckout = unit.steps.find(step => step.name === CHECKOUT_UNIT);
  if (
    tipCheckout?.with?.filter === AFF_TIP_FILTER ||
    tipCheckout?.with?.filter === LEGACY_GUARD_ONLY_FILTER ||
    tipCheckout?.with?.filter === LEGACY_GUARD_TYPECHECK_FILTER
  ) {
    tipCheckout.with.filter = 'blob:none';
  } else if (opts.requireAffTipPack) {
    assert.equal(tipCheckout?.with?.filter, AFF_TIP_FILTER);
  }

  const tipFetch = unit.steps.find(step => step.name === FETCH_HEAD);
  if (
    tipFetch?.if === AFF_PRE_FETCH_IF ||
    tipFetch?.if === LEGACY_GUARD_ONLY_PRE ||
    tipFetch?.if === LEGACY_GUARD_TYPECHECK_PRE
  ) {
    tipFetch.if = NOT_REUSED;
  } else if (opts.requireAffTipPack) {
    assert.equal(tipFetch?.if, AFF_PRE_FETCH_IF);
  }

  const post = unit.steps.filter(step => step.name === AFF_POST_RESTORE_FETCH);
  if (post.length) {
    assert.equal(post.length, 1);
    assert.ok(
      post[0].if === AFF_POST_FETCH_IF ||
        post[0].if === LEGACY_GUARD_ONLY_POST ||
        post[0].if === LEGACY_GUARD_TYPECHECK_POST,
      'Aff post-restore tip fetch gate'
    );
    assert.match(String(post[0].run), /git fetch --no-tags --unshallow/);
    unit.steps = unit.steps.filter(
      step => step.name !== AFF_POST_RESTORE_FETCH
    );
  } else if (opts.requireAffTipPack) {
    assert.fail('Aff post-restore tip fetch required');
  }

  const setups = unit.steps.filter(step => step.name === SETUP_NODE);
  if (setups.length === 2) {
    const early = setups.find(
      step =>
        step.if === AFF_EARLY_SETUP_IF ||
        step.if === LEGACY_GUARD_ONLY_EARLY ||
        step.if === LEGACY_GUARD_TYPECHECK_EARLY
    );
    const late = setups.find(
      step =>
        step.if === AFF_LATE_SETUP_IF || step.if === LEGACY_LATE_WITH_TYPECHECK
    );
    assert.ok(early, 'Aff early tip-lean setup');
    assert.ok(late, 'Aff late remaining/contracts setup');
    assert.equal(early.with?.save_package_cache, 'false');
    assert.equal(early.with?.skip_browser_download, 'true');
    assert.equal(late.with?.save_package_cache, 'false');
    assert.equal(late.with?.skip_browser_download, 'true');
    unit.steps = unit.steps.filter(step => step !== early);
    late.if = LEGACY_COMBINED_SETUP_IF;
  } else if (opts.requireAffTipPack) {
    assert.equal(setups.length, 2, 'Aff early+late Setup Node.js and pnpm');
  }
}

/**
 * Hard-require live Aff tip-pack order (residual-lanes / admission).
 * @param {Step[]} unitSteps
 */
export function assertAffTipPackLiveShapes(unitSteps) {
  const affCheckout = unitSteps.find(step => step.name === CHECKOUT_UNIT);
  assert.equal(affCheckout?.with?.filter, AFF_TIP_FILTER);
  const affPreFetch = unitSteps.find(step => step.name === FETCH_HEAD);
  assert.equal(affPreFetch?.if, AFF_PRE_FETCH_IF);
  const affSetups = unitSteps.filter(step => step.name === SETUP_NODE);
  assert.equal(affSetups.length, 2);
  assert.equal(affSetups[0]?.if, AFF_EARLY_SETUP_IF);
  assert.equal(affSetups[1]?.if, AFF_LATE_SETUP_IF);
  const affPostFetch = unitSteps.find(
    step => step.name === AFF_POST_RESTORE_FETCH
  );
  assert.equal(affPostFetch?.if, AFF_POST_FETCH_IF);
  assert.equal(affPostFetch?.run, affPreFetch?.run);
  assert.ok(
    unitSteps.indexOf(affCheckout) < unitSteps.indexOf(affSetups[0]) &&
      unitSteps.indexOf(affSetups[0]) < unitSteps.indexOf(affPostFetch) &&
      unitSteps.indexOf(affPostFetch) < unitSteps.indexOf(affSetups[1]),
    'Aff tip-lean tip-pack → early setup → post-restore history → late remaining/contracts setup'
  );
}

/**
 * Admission reuse loop: Aff tip-pack step gates. Returns true when handled.
 * @param {Step} step
 * @param {string} gate
 */
export function assertAffTipPackAdmissionStep(step, gate) {
  if (step.name === CHECKOUT_UNIT) {
    assert.equal(step.if, gate);
    assert.equal(step.with?.filter, AFF_TIP_FILTER);
    return true;
  }
  if (step.name === FETCH_HEAD) {
    assert.equal(
      step.if,
      `${gate} && matrix.role != 'guard-unit' && matrix.role != 'source-contracts' && matrix.parity_group != 'typecheck'`
    );
    return true;
  }
  if (step.name === AFF_POST_RESTORE_FETCH) {
    assert.equal(step.if, `${gate} && ${AFF_TIP_LEAN}`);
    return true;
  }
  if (step.name === SETUP_NODE) {
    if (
      String(step.if).includes("matrix.role == 'guard-unit'") ||
      String(step.if).includes("parity_group == 'typecheck'")
    ) {
      assert.equal(step.if, `${gate} && ${AFF_TIP_LEAN}`);
    } else {
      assert.match(
        step.if,
        /^steps\.reuse\.outputs\.reuse != 'true' && \(\(matrix\.parity_group == 'remaining'/
      );
      assert.doesNotMatch(step.if, /matrix\.role == 'guard-unit'/);
      assert.doesNotMatch(step.if, /parity_group == 'typecheck'/);
    }
    return true;
  }
  return false;
}
