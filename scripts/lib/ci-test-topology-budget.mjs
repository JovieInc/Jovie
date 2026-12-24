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
 * A cold TypeScript 6 web-tests program needs ~9.4 GB (JOV-16698), above the
 * heap ceiling; two serialized shards measure ~6.7 GB each. Never drop below
 * this to save wall time.
 */
export const MIN_WEB_TEST_TYPECHECK_SHARDS = 2;

/**
 * The native checker runs the web-tests graph as one program (JOV-17652):
 * shards only re-parse shared declarations and roughly double the wall time.
 */
export const MAX_NATIVE_WEB_TEST_TYPECHECK_SHARDS = 1;

/** Vitest CI shard: max-old-space-size per fork (ci.yml unit tests). */
export const MAX_VITEST_FORK_HEAP_MB = 3072;

/** Max Vitest workers on hosted when heap is MAX_VITEST_FORK_HEAP_MB. */
export const MAX_VITEST_WORKERS_HOSTED = 2;

/** Refuse workflow job timeout above this for ci-fast typecheck (minutes). */
export const MAX_CI_FAST_TYPECHECK_JOB_TIMEOUT_MIN = 30;

export const IDEAL_MERGE_GROUP_RUNNER_MINUTES = 74;
