import { availableParallelism } from 'node:os';
import {
  HOSTED_RUNNER_RAM_MB,
  MAX_VITEST_FORK_HEAP_MB,
} from './ci-test-topology-budget.mjs';

/**
 * Hosted Vitest fork count capped by runner RAM, not raw CPU count (JOV-16988).
 * @param {{
 *   heapMb?: number;
 *   runnerRamMb?: number;
 *   headroomMb?: number;
 *   cpus?: number;
 * }} [options]
 */
export function ciVitestMaxWorkers(options = {}) {
  const heapMb = options.heapMb ?? MAX_VITEST_FORK_HEAP_MB;
  const runnerRamMb = options.runnerRamMb ?? HOSTED_RUNNER_RAM_MB;
  const headroomMb = options.headroomMb ?? 4096;
  const cpus = options.cpus ?? availableParallelism();
  const byMemory = Math.max(1, Math.floor((runnerRamMb - headroomMb) / heapMb));
  return Math.min(cpus, byMemory);
}
