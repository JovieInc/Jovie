/** Start the longest independent proofs in the existing pool. This stable
 * partition preserves every command object, argument and coverage output.
 * Heavy contract Vitest files (including automation-verify) are peeled from the
 * native-queue bundle so they overlap the residual coverage suite and
 * source-admission instead of serializing inside one ~43s process
 * (JOV-16231 control-contracts pole).
 * @template {Array<unknown>} T
 * @param {T[]} commands
 * @returns {T[]}
 */
export function prioritizeControlProofs(commands) {
  const first = commands.filter(([, args]) => {
    if (!Array.isArray(args)) return false;
    if (args.includes('--coverage.include=lib/native-queue-eval.mjs'))
      return true;
    // Misc residual packs (no coverage includes) still start in the first wave.
    // Three packs overlap under CONTROL_TEST_CONCURRENCY (JOV-16231 after #27424).
    if (
      !args.includes('--coverage') &&
      (args.includes('lib/__tests__/ci-script-test-inventory.test.mjs') ||
        args.includes('lib/__tests__/design-exception-registry.test.mjs') ||
        args.includes('lib/__tests__/preview-env-contract.test.mjs'))
    )
      return true;
    if (
      args.includes(
        '--test-coverage-include=scripts/lib/source-admission-policy.mjs'
      )
    )
      return true;
    // Peeled heavy contract suites: single-file Vitest outside the residual
    // native coverage bundle, so they can occupy their own control slots.
    // wf-contract packs + argv boundary + mq-backend peel beside each other
    // (JOV-16231 Ready pole after #27421).
    return (
      args.includes('lib/__tests__/automation-verify.test.mjs') ||
      args.includes('lib/__tests__/ci-fast-lanes.test.mjs') ||
      args.includes('lib/__tests__/ci-fast-workflow-contract.test.mjs') ||
      args.includes('lib/__tests__/ci-fast-workflow-contract-argv.test.mjs') ||
      args.includes('scripts/run-workflow-contract-pack.mjs') ||
      args.includes('lib/__tests__/merge-group-workflow-contract.test.mjs') ||
      args.includes('lib/__tests__/merge-queue-backend.test.mjs')
    );
  });
  return [...first, ...commands.filter(command => !first.includes(command))];
}
