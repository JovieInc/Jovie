/** Start the longest independent proofs in the existing pool. This stable
 * partition preserves every command object, argument and coverage output.
 * Heavy contract Vitest files (including automation-verify) are peeled from the
 * native-queue bundle so they overlap the residual coverage suite and
 * source-admission instead of serializing inside one ~43s process
 * (JOV-16231 control-contracts pole).
 *
 * Ranked lead (not filter order): hosted #27426 showed source-admission marked
 * first-wave but sitting at stage index 11 behind AV/lanes/wf/mq-backend, so
 * the 29s admission wall started ~20s late and ended the control tail. Force
 * admission into a true CONTROL_TEST_CONCURRENCY=6 slot after native+misc
 * (JOV-16231 Ready pole after #27425; STOP +1 concurrency).
 *
 * Hosted #27431: misc B ~39s was dominated by golden-path-source-scope (~33s).
 * Peel that singleton into a first-wave concurrency slot and keep peel ranking
 * (JOV-16231 Ready pole after #27429; STOP +1 concurrency).
 *
 * Hosted #27438: golden-path ~45s and admission ~44s still floored proofs.
 * Split each into two first-wave commands; demote short misc packs out of the
 * ranked lead so concurrency-6 is native + admission×2 + golden×2 + AV
 * (JOV-16231 Ready pole after #27436; STOP +1 concurrency).
 *
 * Hosted #27443: admission-disk+ui still floored proofs at ~25.6s after the
 * #27442 split. Peel disk vs ui into two first-wave processes; demote AV out of
 * the ranked lead so concurrency-6 is native + admission×3 + golden×2
 * (JOV-16231 Ready pole after #27442; STOP +1 concurrency).
 *
 * Hosted #27446: admission-disk still floored first-wave at ~24.1s after the
 * disk/ui peel. Split disk bootstrap vs merge/story into two first-wave
 * processes; demote golden-edges out of the ranked lead so concurrency-6 is
 * native + admission×4 + golden-matrix (JOV-16231 Ready pole after #27444).
 *
 * Hosted #27449: admission-disk peel worked (~18s / merge ~13s) but max
 * wf-contract pack still ~22.8s floored control (Ready 135s). Quad-split
 * wf packs 3→4 shrinks that second-wave wall (JOV-16231; STOP +1 concurrency).
 *
 * Hosted #27452: wf packs demoted (max ~13s) but merge-group-workflow-contract
 * ~20.1s started ~29s into proofs and floored the second-wave tail beside misc
 * (Ready 123s). Promote mg-wf into ranked first-wave; demote short
 * admission-disk-merge (~12s) so concurrency-6 is native + admission×3 +
 * golden-matrix + mg-wf (JOV-16231; STOP +1 concurrency).
 *
 * Hosted #27455: mg-wf first-wave promote worked (started t+0) but Ready
 * regressed to 139s / control 123s; misc C ~18s floored the tail. Misc packs
 * split 3→4 in control-coverage-commands (JOV-16231; STOP +1 concurrency).
 *
 * Hosted #27465 (run 46721176289, clean cache hit): Ready 123s / control 106s.
 * Aff no longer Ready pole. Proofs wall floored by misc residual D
 * (queue-deferred…setup-worktree ~17742ms) which sat in unranked `rest` behind
 * every peeled heavy, so it started ~32s into proofs and ended last. Promote
 * the four misc packs into the immediate residual band after concurrency-6
 * first-wave, longest-measured first (D→B→A→C). Keep pack count at 4; STOP
 * pack-count speculation and STOP +1 concurrency (JOV-16231 / CI-98).
 * @template {Array<unknown>} T
 * @param {T[]} commands
 * @returns {T[]}
 */
export function prioritizeControlProofs(commands) {
  /** @param {unknown} args */
  function leadRank(args) {
    if (!Array.isArray(args)) return null;
    if (args.includes('--coverage.include=lib/native-queue-eval.mjs')) return 0;
    // Admission policy keeps coverage thresholds in its own first-wave process.
    if (
      args.includes(
        '--test-coverage-include=scripts/lib/source-admission-policy.mjs'
      )
    )
      return 1;
    // Disk bootstrap fixtures own a first-wave slot (no coverage gate).
    if (
      args.includes(
        'scripts/lib/__tests__/source-admission-policy-disk.test.mjs'
      ) &&
      !args.includes(
        'scripts/lib/__tests__/source-admission-policy-disk-merge.test.mjs'
      ) &&
      !args.includes(
        'scripts/lib/__tests__/source-admission-policy-ui.test.mjs'
      )
    )
      return 2;
    // UI fixtures own a first-wave slot (no coverage gate).
    if (
      args.includes('scripts/lib/__tests__/source-admission-policy-ui.test.mjs')
    )
      return 3;
    // Golden-path path-matrix keeps a first-wave slot; edges demoted.
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/golden-path-source-scope.test.mjs') &&
      !args.includes('lib/__tests__/golden-path-source-scope-edges.test.mjs')
    )
      return 4;
    // merge-group-workflow-contract promoted into concurrency-6 first-wave.
    if (args.includes('lib/__tests__/merge-group-workflow-contract.test.mjs'))
      return 5;
    // Residual band (ranks 6–9): misc packs by measured #27465 duration, not
    // alphabetic rest order. Longest residual claims the first freed slot.
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/queue-deferred-release-admission.test.mjs')
    )
      return 6;
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/ci-script-test-inventory.test.mjs')
    )
      return 7;
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/actions-cache-gc.test.mjs')
    )
      return 8;
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/preview-env-contract.test.mjs')
    )
      return 9;
    // Disk merge/story demoted behind measured misc residual (short ~8.5s).
    if (
      args.includes(
        'scripts/lib/__tests__/source-admission-policy-disk-merge.test.mjs'
      )
    )
      return 10;
    if (
      !args.includes('--coverage') &&
      args.includes('lib/__tests__/golden-path-source-scope-edges.test.mjs')
    )
      return 11;
    // AV demoted out of concurrency-6 first-wave.
    if (args.includes('lib/__tests__/automation-verify.test.mjs')) return 12;
    // Peeled heavies fill remaining slots after residual misc.
    if (args.includes('lib/__tests__/ci-fast-lanes.test.mjs')) return 13;
    if (args.includes('scripts/run-workflow-contract-pack.mjs')) return 14;
    if (args.includes('lib/__tests__/ci-fast-workflow-contract-argv.test.mjs'))
      return 15;
    if (args.includes('lib/__tests__/merge-queue-backend.test.mjs')) return 16;
    if (args.includes('lib/__tests__/ci-fast-workflow-contract.test.mjs'))
      return 17;
    return null;
  }

  const ranked = [];
  const rest = [];
  for (const command of commands) {
    const rank = leadRank(command[1]);
    if (rank === null) rest.push(command);
    else ranked.push({ rank, command });
  }
  ranked.sort((left, right) => left.rank - right.rank);
  return [...ranked.map(entry => entry.command), ...rest];
}
