/** @typedef {{name?: string, id?: string, shell?: string, if?: string, run?: string, uses?: string, env?: Record<string, string>, 'continue-on-error'?: boolean, with?: Record<string, unknown>}} Step */
/** @typedef {{steps: Step[], if?: string, name?: string, needs?: string | string[], env?: Record<string, string>, permissions?: Record<string, string>, outputs?: Record<string, string>, 'timeout-minutes'?: number, strategy?: {'fail-fast': boolean, matrix: {lane?: string[], proof?: string[], shard?: string[], role?: string[], include?: {shard: string, role: string, parity_group?: string, parity_shard?: string}[]}}, 'runs-on'?: string}} Job */
/** @typedef {{env?: Record<string, string>, jobs: Record<string, Job>, permissions: unknown, on: unknown}} Workflow */

export const DISK_READ_GUARD =
  'Validate disk-read source contracts from trusted base';
export const SETUP_NODE = 'Setup Node.js and pnpm';
export const SETUP_PLAYWRIGHT = 'Setup Playwright warm path';
export const SETUP_PLAYWRIGHT_AFTER_UNITS =
  'Setup Playwright warm path after units';
export const SETUP_PLAYWRIGHT_BEFORE_CONTRACTS =
  'Setup Playwright warm path before source contracts';
export const CHECKOUT_UNIT =
  'Checkout exact source head for unit and merged guard proofs';
export const FETCH_HEAD = 'Fetch head and base history only';
export const PREPARE_MERGED = 'Prepare merged source guard generation';
export const PRESERVE_MERGED = 'Preserve merged action generation';
export const SETUP_MERGED_DEPS = 'Setup merged source dependencies';
export const SETUP_MERGED_BROWSERS = 'Setup merged source browsers';
export const MQ_PARITY_TOOLS = 'Resolve MQ parity tools for older source heads';
export const MQ_PARITY_SCOPE = 'Select MQ parity scope';
export const TYPECHECK_TWIN = 'Run typecheck lane parity';
export const REMAINING_TWIN = 'Run remaining lane parity';
/** JOV-17595: PR twins of the queue's Ovie and deterministic eval jobs. */
export const QUEUE_TWIN_SETUP =
  'Setup Node.js and pnpm for Ovie and eval parity';
export const OVIE_TYPECHECK_TWIN =
  'Typecheck independent Ovie app (ci-typecheck-ovie twin)';
export const OVIE_BUILD_TWIN =
  'Build independent Ovie app (ci-build-ovie twin)';
export const EVALS_TWIN =
  'Run deterministic evals (ci-promptfoo-evals and ci-golden-eval-set twin)';
export const QUEUE_TWIN_STEPS = [
  QUEUE_TWIN_SETUP,
  OVIE_TYPECHECK_TWIN,
  OVIE_BUILD_TWIN,
  EVALS_TWIN,
  // JOV-17305: remaining rows' structural twin on the merged tree.
  'Merge the live base for structural parity',
  'Keep a copy of the merged setup actions',
  'Setup Node.js and pnpm on the merged tree',
  'Setup Playwright on the merged tree',
  'Set up Python (structural regression tests)',
  'Install pytest (structural regression tests)',
  'Run structural ci-fast lane on the merged tree',
  "Put the branch's own files back before cleanup",
];
/** The base's steps with this name. The merged setups run from a copy of their
 * actions: source-structural-parity.contract.test.mjs says why.
 * @param {{ name?: string, uses?: string }[] | undefined} steps
 * @param {string} name
 */
export const withMergedSetupCopy = (steps, name) =>
  (steps ?? [])
    .filter(step => step.name === name)
    .map(step =>
      /^Setup .* on the merged tree$/.test(name)
        ? {
            ...step,
            uses: step.uses?.replace(
              './.github/actions/',
              './tmp/source-guard-actions/'
            ),
          }
        : step
    );
export const QUEUE_TWIN_ROWS = ['ovie-typecheck', 'ovie-build', 'evals'].map(
  group => ({ shard: group, role: 'parity', parity_group: group })
);
/** Retired Aff contracts twin; strip from origin/main baseline comparisons. */
export const SCRIPTS_TYPECHECK_TWIN = 'Run scripts typecheck twin';
export const TWIN_TSC_HOUR = 'Resolve parity tsc cache hour';
export const TWIN_TSC_RESTORE =
  'Restore web tsc incremental state for typecheck parity';
export const UNIT_FLAKY_UPLOAD = 'Preserve retried-then-passed unit tests';
export const PRODUCT_SCREENSHOTS = 'Pull product screenshots (Git LFS)';
export const UNIT_QUARANTINE = 'Load quarantined unit tests';
export const UNIT_WEB = 'Run web unit tests related to the exact PR diff';
export const BASE_PROOF =
  'Bind merged guard proof to base ${{ github.event.pull_request.base.sha }}';
export const WEB_RUNNER_GATE = " && matrix.shard != '4/4'";
export const REUSE_STEP = 'Reuse exact-head proof for a metadata-only edit';

export const LEGACY_SOURCE_LANES = [
  'types',
  'test-types',
  'lint',
  'components',
  'control',
  'workflows',
];
export const SOURCE_LANES = [
  'types',
  'test-types',
  'stories-scripts',
  'lint',
  'components',
  'control-contracts',
  'cli',
  'workflows',
];
export const SOURCE_CONTRACT = 'Run deterministic source contract';
export const NOT_REUSED = "steps.reuse.outputs.reuse != 'true'";
export const GUARD_ROLE = "matrix.role == 'guard-unit'";
export const SOURCE_CONTRACT_ROLE = "matrix.role == 'source-contracts'";

// JOV-18056: the A11y job runs the queue Storybook specs a PR touches.
export const STORYBOOK_PR_STEPS = [
  'Select queue Storybook specs this PR touches',
  'Run selected Storybook specs (merge-queue command)',
];
