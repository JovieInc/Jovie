/**
 * Merge-queue touchfiles for run-affected-tests (keeps planner file under size budget).
 */

/** Shared writer/intake/bisect paths for product-lane foundation and merge-queue controller lanes. */
export const MERGE_QUEUE_WRITER_INTAKE_PATHS = [
  'scripts/lib/__tests__/merge-queue-backend.test.mjs',
  'scripts/lib/__tests__/merge-queue-guard.test.mjs',
  'scripts/lib/__tests__/main-merge-queue-writer-guard.test.mjs',
  'scripts/lib/__tests__/merge-queue-batch-stats.test.mjs',
  'scripts/lib/__tests__/merge-group-batch-bisect.test.mjs',
  'scripts/lib/__tests__/merge-queue-intake.test.mjs',
  'scripts/lib/__tests__/merge-group-workflow-contract.test.mjs',
  'scripts/lib/main-merge-queue-writer-guard.mjs',
  'scripts/lib/merge-queue-batch-stats.mjs',
  'scripts/lib/merge-queue-intake.mjs',
  'scripts/merge-group-batch-bisect.mjs',
  'scripts/main-merge-queue-writer-guard-run.mjs',
  'scripts/merge-queue-intake.mjs',
  'docs/agents/merge-queue-intake.md',
  'scripts/lib/merge-queue-guard.mjs',
  'scripts/lib/resolve-merge-group-path-diff.mjs',
  '.github/workflows/main-merge-queue-writer-guard.yml',
];

export const MERGE_QUEUE_CONTROLLER_PYTHON_TESTS = [
  'scripts/fleet-gate/tests/test_evaluate_fleet_gate.py',
  'scripts/fleet-gate/tests/test_fleet_admission_receipt.py',
  'scripts/tests/test_gh_retry.py',
];

export const MERGE_QUEUE_CONTROLLER_INPUTS = new Set([
  '.github/actions/evaluate-fleet-gate/action.yml',
  '.github/workflows/merge-queue-autoenroll.yml',
  'docs/PR_FLOW.md',
  'scripts/ci-merge-queue-check.mjs',
  'scripts/drain-pr-queue.sh',
  'scripts/fleet-gate/evaluate-fleet-gate.sh',
  'scripts/fleet-gate/fleet_admission_receipt.py',
  'scripts/fleet-gate/tests/test_evaluate_fleet_gate.py',
  'scripts/fleet-gate/tests/test_fleet_admission_receipt.py',
  'scripts/lib/pre-land-changelog.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract.test.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract-argv.test.mjs',
  'scripts/lib/__tests__/ownerless-recovery-policy.test.mjs',
  'scripts/lib/__tests__/pre-land-changelog.test.mjs',
  'scripts/lib/__tests__/pr-check-failures.test.mjs',
  'scripts/lib/ownerless-recovery-policy.mjs',
  'scripts/lib/pr-check-failures.mjs',
  'scripts/lib/upsert-pr-comment.sh',
  'scripts/merge-queue-backend.mjs',
  'scripts/ownerless-recovery-sweeper.mjs',
  'scripts/tests/test_gh_retry.py',
  ...MERGE_QUEUE_WRITER_INTAKE_PATHS,
]);
