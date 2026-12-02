import assert from 'node:assert/strict';
import {
  SCRIPTS_TYPECHECK_TWIN,
  SETUP_PLAYWRIGHT_AFTER_UNITS,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */

/** Aff contracts twin removed; stories-scripts covers typecheck:scripts.
 * @param {string} id
 * @param {string} name
 * @param {number} keptLen
 * @param {number} addedLen
 */
export function isScriptsTypecheckTwinRemoval(id, name, keptLen, addedLen) {
  return (
    id === 'unit' &&
    name === SCRIPTS_TYPECHECK_TWIN &&
    keptLen === 1 &&
    addedLen === 0
  );
}

/** @param {readonly Step[]} unitSteps */
export function assertScriptsTypecheckTwinRemoved(unitSteps) {
  assert.equal(
    unitSteps.some(s => s.name === SCRIPTS_TYPECHECK_TWIN),
    false
  );
}

/** JOV-16231: scripts/ no longer forces web=true (Aff scripts-only cut).
 * Collapse comment + web-selection drift so deepEqual pins everything else.
 * @param {Step} step
 * @param {{ requireScriptsWebCut?: boolean }} [opts]
 */
export function normalizeScriptsWebScopeStep(step, opts = {}) {
  if (step?.id !== 'scope' && step?.name !== 'Select unit-affecting diff') {
    return step;
  }
  const legacyWeb =
    'if changed apps/web packages pnpm-lock.yaml package.json turbo.json scripts .github; then web=true; fi';
  const cutWeb =
    'if changed apps/web packages pnpm-lock.yaml package.json turbo.json .github; then web=true; fi';
  const ciLine = 'if changed scripts .github; then ci=true; fi';
  const canonical = `# Web units follow apps/web + packages + lockfile/tooling + workflow
# YAML. Repo-root scripts/ no longer force web=true.
${cutWeb}`;
  let run = String(step.run ?? '');
  if (opts.requireScriptsWebCut) {
    assert.ok(run.includes(cutWeb), 'scripts must not force web=true');
    assert.ok(
      !run.includes(legacyWeb),
      'legacy scripts→web scope must be gone'
    );
  }
  assert.ok(run.includes(ciLine), 'scripts/.github must still set ci=true');
  // Drop comment drift around the web=true line; keep ci=true verbatim.
  run = run
    .replace(
      /# Web unit tests also import scripts\/ and \.github\/ modules, so\n# those paths select their related tests too\.\n[^\n]*turbo\.json scripts \.github; then web=true; fi/,
      canonical
    )
    .replace(
      /# Web units follow[\s\S]*?turbo\.json \.github; then web=true; fi/,
      canonical
    );
  assert.ok(run.includes(cutWeb));
  return { ...step, run };
}

/**
 * Rewrite the pre-CI-28 setup form so deepEqual can pin the rest of the step.
 * Old: `matrix.shard == '4/4' || (reuse != true && (…))`
 * New: `reuse != true && (matrix.shard == '4/4' || …)`
 * @param {string} ifExpr
 */
export function rewriteUnitSetupReuseGate(ifExpr) {
  const playwright =
    /^matrix\.shard == '4\/4' \|\| \(steps\.reuse\.outputs\.reuse != 'true' && steps\.scope\.outputs\.web == 'true'\)$/;
  if (playwright.test(ifExpr)) {
    return "steps.reuse.outputs.reuse != 'true' && (matrix.shard == '4/4' || steps.scope.outputs.web == 'true')";
  }
  const node =
    /^matrix\.shard == '4\/4' \|\| \(steps\.reuse\.outputs\.reuse != 'true' && \((.+)\)\)$/;
  const match = ifExpr.match(node);
  if (match) {
    return `steps.reuse.outputs.reuse != 'true' && (matrix.shard == '4/4' || ${match[1]})`;
  }
  return ifExpr;
}

/**
 * CI-96 Aff lean setup-node-pnpm inputs: assert when required, then strip so
 * original-jobs deepequal still pins the rest against origin/main.
 * @param {Step} step
 * @param {{ requireScriptsWebCut?: boolean }} [opts]
 * @returns {Step}
 */
export function normalizeAffLeanSetupNodeWith(step, opts = {}) {
  if (!step?.with) return step;
  if (opts.requireScriptsWebCut) {
    assert.equal(step.with.save_package_cache, 'false');
    assert.equal(step.with.skip_browser_download, 'true');
  }
  const { with: _ownedLeanSetup, ...rest } = step;
  return rest;
}

/** CI-100 control-contracts lean setup expressions on original-jobs.
 * Assert when required, then strip so deepequal pins the rest.
 * @param {Step} step
 * @param {{ requireControlLeanSetup?: boolean }} [opts]
 * @returns {Step}
 */
export function normalizeControlLeanSetupNodeWith(step, opts = {}) {
  if (step?.uses !== './.github/actions/setup-node-pnpm') return step;
  if (!step?.with) return step;
  // requireControlLeanSetup is asserted in parallel-migration / residual-lanes
  // before this strip; strip always so original-jobs deepequal pins the rest.
  if (opts.requireControlLeanSetup) {
    assert.equal(
      step.with.save_package_cache,
      "${{ matrix.lane == 'control-contracts' && 'false' || 'true' }}"
    );
    assert.equal(
      step.with.skip_browser_download,
      "${{ matrix.lane == 'control-contracts' && 'true' || 'false' }}"
    );
  }
  const { with: _ownedControlLeanSetup, ...rest } = step;
  return rest;
}

/** Late Chromium warm after units: scripts-only Aff (web=false) skips PW.
 * @param {Step} step
 * @param {{ requireScriptsWebCut?: boolean }} [opts]
 */
export function normalizeLatePlaywrightWebGate(step, opts = {}) {
  if (step?.name !== SETUP_PLAYWRIGHT_AFTER_UNITS) return step;
  const legacy =
    "steps.reuse.outputs.reuse != 'true' && matrix.role == 'guard-unit'";
  const gated = `${legacy} && steps.scope.outputs.web == 'true'`;
  const ifExpr = String(step.if ?? '');
  if (opts.requireScriptsWebCut) {
    assert.equal(ifExpr, gated);
  }
  if (ifExpr === legacy || ifExpr === gated) {
    return { ...step, if: gated };
  }
  return step;
}
