/**
 * Merge-group jobs that allocate heavy matrix shards or long-runner capacity.
 * They must wait on ci-merge-group-live-ref before scheduling (JOV-17037).
 */
export const MERGE_GROUP_HEAVY_GATE_JOB_IDS = Object.freeze([
  'ci-unit-tests',
  'ci-fast-remaining-shards',
  'ci-fast-structural-lanes-shards',
  'ci-exact-head-coverage-shard',
  'ci-storybook-surfaces',
  'ci-build-layout',
  'ci-build-ovie',
  'ci-typecheck-ovie',
  'ci-ios',
  'ci-macos',
  'ci-cross-product-integration',
  'ci-promptfoo-evals',
  'ci-golden-eval-set',
]);

/** YAML fragment for merge_group heavy-gate if (live ref still exists). */
export const MERGE_GROUP_LIVE_REF_IF_FRAGMENT = `(
        github.event_name != 'merge_group' ||
        (
          needs.ci-merge-group-live-ref.result == 'success' &&
          needs.ci-merge-group-live-ref.outputs.live == 'true'
        )
      )`;

/** Job-level concurrency for superseded PR rebuilds (after live-ref exposes pr_number). */
export const MERGE_GROUP_HEAVY_JOB_CONCURRENCY_YAML = `    concurrency:
      group: \${{ github.event_name == 'merge_group' && needs.ci-merge-group-live-ref.outputs.pr_number != '' && format('ci-heavy-pr-{0}', needs.ci-merge-group-live-ref.outputs.pr_number) || format('ci-heavy-run-{0}', github.run_id) }}
      cancel-in-progress: \${{ github.event_name == 'merge_group' && needs.ci-merge-group-live-ref.outputs.pr_number != '' }}
`;
