/**
 * CI test topology budgets (JOV-16988 / JOV-16698 / ideal merge-group minutes).
 *
 * Aligns with docs/ci/affected-only-merge-group-ci.md (~74 runner-minutes per
 * merge group target) and docs/ci/fast-gate-pilot-spec.md (≤6 min fast-gate wall).
 * GB-162 ideal-CI-minutes work should ratchet here — do not raise ceilings to
 * paper over slow or bloated jobs.
 */

export const CI_TEST_TOPOLOGY_SCHEMA = 'jovie-ci-test-topology-budget/v1';

/** Hosted `ubuntu-latest` envelope for Vitest + tsc lanes. */
export const HOSTED_RUNNER_RAM_MB = 16 * 1024;

/** Per-process V8 heap ceiling for web typecheck / web-tests / web-stories. */
export const MAX_WEB_TYPECHECK_HEAP_MB = 8192;

/**
 * The web-tests program runs on the native TypeScript checker (JOV-17652),
 * which has no V8 heap: one cold program peaks near 6 GB RSS on a 16 GB
 * runner. The JS compiler needed ~9.4 GB of V8 heap and ran two serialized
 * shards (JOV-16698), which re-parse shared declarations and cost ~50% more
 * wall time. Sharding may not come back.
 */
export const MAX_WEB_TEST_TYPECHECK_SHARDS = 1;

/** Vitest CI shard: max-old-space-size per fork (ci.yml unit tests). */
export const MAX_VITEST_FORK_HEAP_MB = 3072;

/** Max Vitest workers on hosted when heap is MAX_VITEST_FORK_HEAP_MB. */
export const MAX_VITEST_WORKERS_HOSTED = 2;

/** Refuse workflow job timeout above this for ci-fast typecheck (minutes). */
export const MAX_CI_FAST_TYPECHECK_JOB_TIMEOUT_MIN = 30;

export const IDEAL_MERGE_GROUP_RUNNER_MINUTES = 74;
