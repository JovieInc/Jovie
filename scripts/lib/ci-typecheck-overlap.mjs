/**
 * Whether the typecheck lane group may start its tsc children concurrently.
 *
 * The group runs three graphs as three separate processes: the product program
 * (`tsc -p tsconfig.typecheck.json`), the web-tests program and the web-stories
 * program. Each one declares its own V8 heap ceiling in
 * apps/web/package.json, so concurrency here is a memory decision, not a
 * decision about which event triggered CI.
 *
 * Measured evidence (2026-12-08): with the three lanes overlapped, nine of
 * eighteen merge_group builds lost `ci-fast (typecheck)` to an external
 * SIGTERM (exit 143) 141-190 s into the lane, with no lane output — the lock
 * file kills the whole lane tree, so the group throws away all 70-101 of its
 * jobs. A green run finishes that lane in ~139 s, so the kill lands exactly on
 * the graph's RSS peak. `pull_request`, which serialized these lanes, did not
 * fail that way. The three declared ceilings fit no 16 GB runner:
 * 3 x 8192 MB > 16384 MB before node, turbo and pnpm overhead.
 *
 * Overlap is therefore opt-in and budget-checked. `CI_FAST_TYPECHECK_OVERLAP=true`
 * only overlaps when the declared ceilings fit the runner budget; anything else
 * serializes, which costs a few minutes of wall time on a job that is not the
 * group's critical path and keeps the other lanes green.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WEB_TEST_TYPECHECK_HEAP_MB } from './web-test-selectors.mjs';

/** GitHub-hosted `ubuntu-latest`: 4 vCPU / 16 GB. */
export const RUNNER_MEMORY_MB = 16 * 1024;
/** Kernel, turbo, pnpm and node_modules metadata outside the V8 heaps. */
export const RUNNER_MEMORY_RESERVE_MB = 2 * 1024;
/** Ceiling used when apps/web/package.json cannot be read. */
export const DEFAULT_TYPECHECK_HEAP_MB = 8 * 1024;

const LANE_SCRIPTS = Object.freeze({
  web: 'typecheck',
  tests: 'typecheck:tests',
  stories: 'typecheck:stories',
});

const heapOf = script =>
  Number(
    /--max-old-space-size=(\d+)/.exec(String(script ?? ''))?.[1] ??
      DEFAULT_TYPECHECK_HEAP_MB
  );

/**
 * Declared heap ceilings per typecheck lane, read from the package.json the
 * scripts actually run, so a raised ceiling cannot silently outgrow the runner.
 * @returns {Record<'web' | 'tests' | 'stories', number>}
 */
export function typecheckHeapCeilingsMb() {
  let scripts = {};
  try {
    scripts = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', 'apps', 'web', 'package.json'),
        'utf8'
      )
    ).scripts;
  } catch {
    scripts = {};
  }
  return /** @type {Record<'web' | 'tests' | 'stories', number>} */ ({
    web: heapOf(scripts[LANE_SCRIPTS.web]),
    tests: Math.max(
      heapOf(scripts[LANE_SCRIPTS.tests]),
      WEB_TEST_TYPECHECK_HEAP_MB
    ),
    stories: heapOf(scripts[LANE_SCRIPTS.stories]),
  });
}

/** @param {Record<string, number>} [ceilingsMb] */
export function typecheckHeapTotalMb(ceilingsMb = typecheckHeapCeilingsMb()) {
  return Object.values(ceilingsMb).reduce(
    (sum, ceiling) => sum + (Number(ceiling) || 0),
    0
  );
}

/**
 * Overlapping three heaps is only safe when their sum fits the runner budget.
 * @param {Record<string, number>} [ceilingsMb]
 * @param {number} [budgetMb]
 */
export function overlapFitsRunnerMemory(
  ceilingsMb = typecheckHeapCeilingsMb(),
  budgetMb = RUNNER_MEMORY_MB - RUNNER_MEMORY_RESERVE_MB
) {
  return typecheckHeapTotalMb(ceilingsMb) <= budgetMb;
}

/**
 * The runner's memory budget, overridable for a larger runner:
 * `CI_FAST_TYPECHECK_MEMORY_MB` declares the memory this job actually has.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function runnerMemoryBudgetMb(env = process.env) {
  const declared = Number.parseInt(env.CI_FAST_TYPECHECK_MEMORY_MB ?? '', 10);
  if (!Number.isInteger(declared) || declared < RUNNER_MEMORY_RESERVE_MB)
    return RUNNER_MEMORY_MB - RUNNER_MEMORY_RESERVE_MB;
  return declared - RUNNER_MEMORY_RESERVE_MB;
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @param {Record<string, number>} [ceilingsMb]
 * @returns {boolean}
 */
export function shouldOverlapTypecheckLanes(
  env = process.env,
  ceilingsMb = typecheckHeapCeilingsMb()
) {
  if (env.CI_FAST_TYPECHECK_OVERLAP !== 'true') return false;
  return overlapFitsRunnerMemory(ceilingsMb, runnerMemoryBudgetMb(env));
}

/**
 * One line for the lane log, so the next killed typecheck lane names its
 * concurrency decision instead of leaving an empty log.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {Record<string, number>} [ceilingsMb]
 */
export function typecheckOverlapReason(
  env = process.env,
  ceilingsMb = typecheckHeapCeilingsMb()
) {
  const total = typecheckHeapTotalMb(ceilingsMb);
  const budget = runnerMemoryBudgetMb(env);
  if (shouldOverlapTypecheckLanes(env, ceilingsMb)) {
    return `overlapped (declared heaps ${total} MB within the ${budget} MB budget)`;
  }
  if (env.CI_FAST_TYPECHECK_OVERLAP === 'true') {
    return `serial (CI_FAST_TYPECHECK_OVERLAP=true refused: declared heaps ${total} MB exceed the ${budget} MB budget)`;
  }
  return `serial (declared heaps ${total} MB exceed the ${budget} MB budget; set CI_FAST_TYPECHECK_OVERLAP=true only with ceilings that fit)`;
}
