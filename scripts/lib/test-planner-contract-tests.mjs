/** Behavioral contracts for script and preflight-check selection, dependency discovery and trusted snapshots. */
export const TEST_PLANNER_CONTRACT_TESTS = Object.freeze([
  'scripts/preflight-route-metadata.test.mjs',
  'scripts/lib/__tests__/preflight-date-checks.test.mjs',
  'scripts/lib/__tests__/script-contract-affected.test.mjs',
  'scripts/lib/ci-source-guard-shard.test.mjs',
  'scripts/lib/ci-fast-lane-shard.test.mjs',
  'scripts/lib/__tests__/source-validation-parallel.test.mjs',
  'scripts/lib/__tests__/test-file-dependencies.test.mjs',
  'scripts/lib/__tests__/trusted-test-planner-snapshot.test.mjs',
  'scripts/lib/__tests__/product-shot-test-producers.test.mjs',
  'scripts/invariants/art-direction/media-color-fit.test.mjs',
  'scripts/design/pen-accepted.test.mjs',
  'scripts/invariants/pen-golden-path.test.mjs',
  'scripts/invariants/pen-golden-path.repo-source.test.mjs',
  'scripts/invariants/pen-still-diff.test.mjs',
  'scripts/invariants/pen-still-diff-guardrails.test.mjs',
  'scripts/invariants/e2e-matrix-topology.test.mjs',
]);
