import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as yamlLoad } from 'js-yaml';
import {
  E2E_MATRIX_BROWSER_PROJECTS,
  E2E_MATRIX_CI_RETRIES,
  E2E_MATRIX_HARD_KILL_MINUTES,
  E2E_MATRIX_JOB_TIMEOUT_MINUTES,
  E2E_MATRIX_MAX_PARALLEL,
  E2E_MATRIX_PLAYWRIGHT_GLOBAL_TIMEOUT_MS,
  E2E_MATRIX_SHARD_COUNT,
  E2E_MATRIX_SHARD_INDICES,
  E2E_MATRIX_TEST_STEP_TIMEOUT_MINUTES,
  E2E_MATRIX_WORKFLOW_PATH,
} from '../lib/e2e-matrix-topology.mjs';

export const E2E_MATRIX_TOPOLOGY_INVARIANT = 'JOV-INV-E2E-MATRIX-TOPOLOGY';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const FORBIDDEN_PUSH_TRIGGERS = ['push', 'pull_request', 'merge_group'];

/**
 * @param {string} [repoRoot]
 * @returns {string[]}
 */
export function validateE2eMatrixTopology(repoRoot = REPO_ROOT) {
  const errors = [];
  const workflowPath = resolve(repoRoot, E2E_MATRIX_WORKFLOW_PATH);
  const source = readFileSync(workflowPath, 'utf8');
  const workflow =
    /** @type {{on?: unknown, jobs: Record<string, unknown>}} */ (
      yamlLoad(source)
    );

  const on = workflow.on;
  for (const trigger of FORBIDDEN_PUSH_TRIGGERS) {
    const hasTrigger =
      on === trigger ||
      (Array.isArray(on) && on.includes(trigger)) ||
      (on && typeof on === 'object' && Object.hasOwn(on, trigger));
    if (hasTrigger) {
      errors.push(
        `${E2E_MATRIX_WORKFLOW_PATH} must not run on ${trigger}; use clock dispatch or workflow_dispatch only`
      );
    }
  }

  const matrixJob = /** @type {{
    'timeout-minutes'?: number,
    strategy?: { 'max-parallel'?: number, matrix?: { browser?: string[], shard?: number[] } },
    steps?: Array<{ id?: string, 'timeout-minutes'?: number, run?: string }>,
  }} */ (workflow.jobs['e2e-full-matrix']);

  if (!matrixJob) {
    errors.push('e2e-full-matrix job is missing');
    return errors;
  }

  if (matrixJob['timeout-minutes'] !== E2E_MATRIX_JOB_TIMEOUT_MINUTES) {
    errors.push(
      `e2e-full-matrix job timeout-minutes must be ${E2E_MATRIX_JOB_TIMEOUT_MINUTES}, got ${matrixJob['timeout-minutes']}`
    );
  }

  if (matrixJob.strategy?.['max-parallel'] !== E2E_MATRIX_MAX_PARALLEL) {
    errors.push(
      `e2e-full-matrix max-parallel must be ${E2E_MATRIX_MAX_PARALLEL}`
    );
  }

  const matrix = matrixJob.strategy?.matrix;
  if (
    JSON.stringify(matrix?.browser) !==
    JSON.stringify(E2E_MATRIX_BROWSER_PROJECTS)
  ) {
    errors.push(
      `e2e-full-matrix browser matrix must be ${JSON.stringify(E2E_MATRIX_BROWSER_PROJECTS)}`
    );
  }
  if (
    JSON.stringify(matrix?.shard) !== JSON.stringify(E2E_MATRIX_SHARD_INDICES)
  ) {
    errors.push(
      `e2e-full-matrix shard matrix must be 1..${E2E_MATRIX_SHARD_COUNT}`
    );
  }

  const testStep = matrixJob.steps?.find(step => step.id === 'e2e-matrix');
  if (!testStep?.run) {
    errors.push('e2e-full-matrix is missing the e2e-matrix test step');
    return errors;
  }

  if (testStep['timeout-minutes'] !== E2E_MATRIX_TEST_STEP_TIMEOUT_MINUTES) {
    errors.push(
      `e2e-matrix step timeout-minutes must be ${E2E_MATRIX_TEST_STEP_TIMEOUT_MINUTES}`
    );
  }

  const hardKill = testStep.run.match(/timeout --verbose --signal=KILL (\d+)m/);
  const globalTimeout = testStep.run.match(/--global-timeout=(\d+)/);
  if (!hardKill || Number(hardKill[1]) !== E2E_MATRIX_HARD_KILL_MINUTES) {
    errors.push(
      `e2e-matrix hard kill must be ${E2E_MATRIX_HARD_KILL_MINUTES}m`
    );
  }
  if (
    !globalTimeout ||
    Number(globalTimeout[1]) !== E2E_MATRIX_PLAYWRIGHT_GLOBAL_TIMEOUT_MS
  ) {
    errors.push(
      `e2e-matrix --global-timeout must be ${E2E_MATRIX_PLAYWRIGHT_GLOBAL_TIMEOUT_MS}`
    );
  }

  if (
    !testStep.run.includes(
      `--shard=\${{ matrix.shard }}/${E2E_MATRIX_SHARD_COUNT}`
    )
  ) {
    errors.push(
      `e2e-matrix playwright command must shard with /${E2E_MATRIX_SHARD_COUNT}`
    );
  }

  if (Number(globalTimeout?.[1]) >= E2E_MATRIX_HARD_KILL_MINUTES * 60 * 1000) {
    errors.push(
      'playwright --global-timeout must stay below the hard kill wrapper'
    );
  }

  if (matrixJob['timeout-minutes'] > 30) {
    errors.push(
      'e2e-full-matrix job timeout-minutes must not exceed 30 (misconfigured matrix)'
    );
  }

  if (!workflow.jobs['provision-e2e-full-neon']) {
    errors.push(
      'provision-e2e-full-neon job is required so matrix shards reuse one Neon branch per browser'
    );
  }

  const topologyModule = readFileSync(
    resolve(repoRoot, 'scripts/lib/e2e-matrix-topology.mjs'),
    'utf8'
  );
  if (
    !topologyModule.includes(
      `export const E2E_MATRIX_CI_RETRIES = ${E2E_MATRIX_CI_RETRIES}`
    )
  ) {
    errors.push('E2E_MATRIX_CI_RETRIES drifted from invariant expectation');
  }

  return errors;
}
