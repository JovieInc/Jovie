import { totalmem } from 'node:os';

/** Peak resident memory of one web tsc child (measured ~5.6GB; tests lane caps at 8GB heap). */
export const TSC_PEAK_BYTES = 6 * 1024 ** 3;
/** Memory kept free for the runner, node itself and the OS page cache. */
export const RUNNER_HEADROOM_BYTES = 2 * 1024 ** 3;

/**
 * How many typecheck lanes may run their tsc children at once.
 *
 * The answer comes from the runner's memory, never from the event alone:
 * merge_group used to start all three ~5.6GB tsc processes on a 16GB hosted
 * runner, which ran out of heap or got the runner killed (exit 143) only in
 * the merge queue, never on the PR (2026-12-05: 8 queue ejections in 10h).
 *
 * pull_request Source Validation twins share their job with unit tests, so
 * they stay serial (#26276).
 * Override with CI_FAST_TYPECHECK_OVERLAP=true (all lanes), false (serial) or
 * a positive integer slot count.
 *
 * @param {number} laneCount
 * @param {{ eventName?: string, env?: NodeJS.ProcessEnv, memoryBytes?: number }} [options]
 * @returns {number} slots in [1, laneCount]; 1 means serial.
 */
export function typecheckOverlapSlots(
  laneCount,
  {
    eventName = process.env.GITHUB_EVENT_NAME,
    env = process.env,
    memoryBytes = totalmem(),
  } = {}
) {
  const lanes = Math.max(1, Math.floor(laneCount));
  const override = env.CI_FAST_TYPECHECK_OVERLAP;
  if (override === 'true') return lanes;
  if (override === 'false') return 1;
  if (override && /^[1-9]\d*$/.test(override)) {
    return Math.min(lanes, Number(override));
  }
  if (eventName === 'pull_request') return 1;
  const fit = Math.floor(
    (memoryBytes - RUNNER_HEADROOM_BYTES) / TSC_PEAK_BYTES
  );
  return Math.min(lanes, Math.max(1, fit));
}

/**
 * The typecheck lanes to start up front. Later lanes start when the lane loop
 * reaches them, after the earlier ones finished, so at most `slots` tsc
 * children coexist. Empty when serial.
 *
 * @template T
 * @param {readonly T[]} lanes
 * @param {Parameters<typeof typecheckOverlapSlots>[1]} [options]
 * @returns {T[]}
 */
export function overlappedTypecheckLanes(lanes, options) {
  const slots = typecheckOverlapSlots(lanes.length, options);
  return slots > 1 ? lanes.slice(0, slots) : [];
}
