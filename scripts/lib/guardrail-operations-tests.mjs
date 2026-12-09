// node:test files the Guardrails operations lane runs (runGuardrails in
// scripts/ci-fast-lanes.mjs). Split out of ci-fast-lanes.mjs to keep it under
// the size-500 ratchet; ci-fast-lanes re-exports it unchanged.

export const GUARDRAIL_OPERATIONS_TESTS = Object.freeze([
  'scripts/cleanup-stale-dev.test.mjs',
  'scripts/desktop-release-guard.test.mjs',
  'scripts/desktop-installed-apps-audit.test.mjs',
  'scripts/artifact-freshness-reconcile.test.mjs',
  'scripts/lib/artifact-freshness-certified.test.mjs',
  'scripts/lib/artifact-freshness-graph.test.mjs',
  'scripts/lib/artifact-freshness-stamp.test.mjs',
  'scripts/lib/publication-observation.test.mjs',
  'scripts/dev-web-fast.test.mjs',
  'scripts/ios-guardrail-rollout-audit.test.mjs',
  'scripts/swift-arch/guard.test.mjs',
  'scripts/version-fanout-guard.test.mjs',
  'scripts/version-stamp.test.mjs',
  'scripts/agent/preflight.test.mjs',
  'scripts/agent/pen-save-receipt.test.mjs',
  'scripts/agent/pen-live-canvas-persist.test.mjs',
  'scripts/agent/pen-cold-readback.test.mjs',
  'scripts/agent/pen-par/pen-par.test.mjs',
  'scripts/agent/pen-instance-drift.test.mjs',
  'scripts/skill-governance-guard.test.mjs',
  'scripts/skill-catalog.test.mjs',
  'scripts/skill-packs/freshness.test.mjs',
  'scripts/skill-lint.test.mjs',
  'scripts/skill-evals/skill-evals.test.mjs',
  'scripts/skill-evals/inventory.test.mjs',
  'scripts/agent-web-contract.test.mjs',
  'scripts/dev-loop-contract.test.mjs',
]);
