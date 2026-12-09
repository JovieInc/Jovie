/**
 * Shipping custody (enroll, relay, fleet rules, merge-group hygiene) must stay on
 * GitHub-hosted runners so Gem outages never stall labels, reruns, or policy gates.
 * Lane execution (LLM fixes) may still use Gem; see docs/operations/SHIPPING_CLOUD_CUSTODY.md.
 */
export const SHIPPING_CUSTODY_HOSTED_RUNNER = 'ubuntu-24.04';

/**
 * Jobs that must pin {@link SHIPPING_CUSTODY_HOSTED_RUNNER} literally (no
 * vars.RUNNER_CONTROL_PLANE). Each tuple is [workflowFileName, jobId].
 * @type {ReadonlyArray<readonly [string, string]>}
 */
export const SHIPPING_CUSTODY_PINNED_JOBS = [
  ['lane-fix-relay.yml', 'rerun-unacquired'],
  ['lane-fix-relay.yml', 'relay'],
  ['lane-fix-relay.yml', 'clear-settled-red'],
  ['merge-group-dead-run-sweep.yml', 'sweep'],
  ['summer-pr-no-stall.yml', 'reclaim'],
  ['pr-fleet-rules.yml', 'fleet'],
  ['pr-targets-main.yml', 'pr-targets-main'],
];
