/**
 * TIM-210: contract for the same-shard source dependency generation
 * preserve/restore pair in `source-validation.yml`.
 *
 * The pair may only ever be an optimization: both steps are gated on the
 * source-contracts role, neither may become blocking, the restore may only run
 * after a capture, and the existing reinstall steps must stay in charge
 * whenever nothing was restored.
 *
 * @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step
 */

// TIM-210: same-shard source dependency generation preserve/restore. Both are
// no-ops outside the source-contracts role and neither may block the job.
export const PRESERVE_SOURCE_GENERATION =
  'Preserve source dependency generation';
export const RESTORE_SOURCE_GENERATION =
  'Restore preserved source dependency generation';

// JOV-18256: these setups now run the preserved copy of the same action.
const STRUCTURAL_SETUPS = new Map([
  ['Setup Node.js and pnpm on the merged tree', 'setup-node-pnpm'],
  ['Setup Playwright on the merged tree', 'setup-playwright'],
]);

const REINSTALL_DEPS = 'Restore source head dependencies';
const REINSTALL_BROWSERS = 'Restore source head browsers';
const PRESERVE_SCRIPT = `set -euo pipefail
[[ "$SOURCE_GUARD_TRUSTED_REF" =~ ^[0-9a-f]{40}$ ]] || exit 1
root="$(mktemp -d "$RUNNER_TEMP/source-generation-helper.XXXXXX")"
trap 'rm -rf "$root"' EXIT
if ! git --no-replace-objects cat-file blob "$SOURCE_GUARD_TRUSTED_REF:scripts/lib/source-generation-preserve.mjs" > "$root/source-generation-preserve.mjs"; then
  printf 'captured=false\\nrestored=false\\n' >> "$GITHUB_OUTPUT"
  exit 0
fi
node "$root/source-generation-preserve.mjs"
`;

/**
 * TIM-210: the generation restore inserts one fallback clause into the
 * existing reinstall steps. Strip it so deepEqual still pins the rest.
 * @param {string} ifExpr
 */
export function stripSourceGenerationFallback(ifExpr) {
  return ifExpr
    .replace(
      /\s*&&\s*steps\.source_generation_restore\.outputs\.restored != 'true'/,
      ''
    )
    .replace(
      /\(steps\.source_head_dependencies\.outcome == 'success' \|\| steps\.source_generation_restore\.outputs\.restored == 'true'\)/,
      "steps.source_head_dependencies.outcome == 'success'"
    );
}

/** @param {Step} step @returns {Step} */
export function normalizeSourceGenerationStep(step) {
  if (
    [PRESERVE_SOURCE_GENERATION, RESTORE_SOURCE_GENERATION].includes(
      step.name
    ) &&
    step.run === PRESERVE_SCRIPT &&
    step.env?.SOURCE_GUARD_TRUSTED_REF ===
      '${{ steps.source_guard_merge.outputs.trusted_ref }}'
  ) {
    const env = { ...step.env };
    delete env.SOURCE_GUARD_TRUSTED_REF;
    return {
      ...step,
      env,
      run: 'node scripts/lib/source-generation-preserve.mjs',
    };
  }
  const action = STRUCTURAL_SETUPS.get(step.name);
  if (action && step.uses === `./tmp/source-guard-actions/${action}`)
    return { ...step, uses: `./.github/actions/${action}` };
  if (step.name !== REINSTALL_DEPS && step.name !== REINSTALL_BROWSERS)
    return step;
  return {
    ...step,
    if: stripSourceGenerationFallback(String(step.if ?? '')),
  };
}

/**
 * Assert the preserve/restore pair keeps its optimization-only shape.
 * @param {Step[]} unitSteps
 */
export function assertSourceGenerationPreserve(unitSteps) {
  const preserve = unitSteps.filter(
    step => step.name === PRESERVE_SOURCE_GENERATION
  );
  const restore = unitSteps.filter(
    step => step.name === RESTORE_SOURCE_GENERATION
  );
  if (preserve.length !== 1 || restore.length !== 1) {
    throw new Error(
      `${PRESERVE_SOURCE_GENERATION} and ${RESTORE_SOURCE_GENERATION} must each appear once in the unit job`
    );
  }
  for (const step of [preserve[0], restore[0]]) {
    if (step['continue-on-error'] === true) {
      throw new Error(`${step.name} must not need continue-on-error`);
    }
    if (!/matrix\.role == 'source-contracts'/.test(String(step.if ?? ''))) {
      throw new Error(
        `${step.name} must be gated on the source-contracts role`
      );
    }
    if (
      step.run !== PRESERVE_SCRIPT ||
      step.env?.SOURCE_GUARD_TRUSTED_REF !==
        '${{ steps.source_guard_merge.outputs.trusted_ref }}'
    ) {
      throw new Error(`${step.name} must run ${PRESERVE_SCRIPT}`);
    }
  }
  if (
    !/steps\.source_guard_merge\.outputs\.dependency_changed == 'true'/.test(
      String(preserve[0].if)
    )
  ) {
    throw new Error(
      `${PRESERVE_SOURCE_GENERATION} must only capture when the merge moved the dependency generation`
    );
  }
  if (
    !/steps\.source_generation_preserve\.outputs\.captured == 'true'/.test(
      String(restore[0].if)
    )
  ) {
    throw new Error(
      `${RESTORE_SOURCE_GENERATION} must only run after a capture`
    );
  }

  const reinstall = unitSteps.find(step => step.name === REINSTALL_DEPS);
  if (!reinstall) throw new Error(REINSTALL_DEPS);
  if (
    !/steps\.source_generation_restore\.outputs\.restored != 'true'/.test(
      String(reinstall.if ?? '')
    )
  ) {
    throw new Error(
      `${REINSTALL_DEPS} must stay the fallback whenever nothing was restored`
    );
  }
  const browsers = unitSteps.find(step => step.name === REINSTALL_BROWSERS);
  if (!browsers) throw new Error(REINSTALL_BROWSERS);
  if (
    !/steps\.source_generation_restore\.outputs\.restored == 'true'/.test(
      String(browsers.if ?? '')
    )
  ) {
    throw new Error(
      `${REINSTALL_BROWSERS} must accept a restored generation as satisfied`
    );
  }

  const at = name => unitSteps.findIndex(step => step.name === name);
  if (
    !(at(PRESERVE_SOURCE_GENERATION) < at('Setup merged source dependencies'))
  )
    throw new Error(
      `${PRESERVE_SOURCE_GENERATION} must capture before the merged install`
    );
  if (!(at(RESTORE_SOURCE_GENERATION) < at(REINSTALL_DEPS)))
    throw new Error(
      `${RESTORE_SOURCE_GENERATION} must run before the reinstall fallback`
    );
}
