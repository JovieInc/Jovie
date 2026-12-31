import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as yamlLoad } from 'js-yaml';
import {
  CI_PLAYWRIGHT_SETUP_STEP_TIMEOUT_MINUTES,
  SETUP_PLAYWRIGHT_ACTION_PATH,
  SETUP_PLAYWRIGHT_TIMED_RUN_STEP_NAMES,
} from '../lib/ci-playwright-setup-topology.mjs';

export const CI_PLAYWRIGHT_SETUP_TIMEOUT_INVARIANT =
  'JOV-INV-CI-PLAYWRIGHT-SETUP-TIMEOUT';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CI_WORKFLOW_PATH = '.github/workflows/ci.yml';
const REMAINING_SHARDS_JOB = 'ci-fast-remaining-shards';
const REMAINING_PLAYWRIGHT_STEP = 'Setup Playwright (Chromium)';
const SHELL_TIMEOUT_RE =
  /timeout --preserve-status ["']?\$PLAYWRIGHT_SETUP_STEP_TIMEOUT/;

/**
 * @param {string} [repoRoot]
 * @returns {string[]}
 */
export function validateCiPlaywrightSetupTimeout(repoRoot = REPO_ROOT) {
  const errors = [];
  const actionPath = resolve(repoRoot, SETUP_PLAYWRIGHT_ACTION_PATH);
  const actionYaml = readFileSync(actionPath, 'utf8');
  const action =
    /** @type {{ runs: { steps?: Array<{ name?: string, 'timeout-minutes'?: number, run?: string }> } }} */ (
      yamlLoad(actionYaml)
    );

  if (/\n\s+timeout-minutes:\s*\d+/u.test(actionYaml)) {
    errors.push(
      `${SETUP_PLAYWRIGHT_ACTION_PATH} must not set timeout-minutes on composite steps (GitHub rejects it); use shell timeout or the workflow step that calls this action`
    );
  }

  const restore = action.runs.steps?.find(
    s => s.name === 'Restore Playwright browsers'
  );
  if (!restore) {
    errors.push(
      `${SETUP_PLAYWRIGHT_ACTION_PATH} is missing step "Restore Playwright browsers"`
    );
  } else if (restore.run) {
    errors.push(
      `${SETUP_PLAYWRIGHT_ACTION_PATH} "Restore Playwright browsers" must use actions/cache restore, not run`
    );
  }

  for (const stepName of SETUP_PLAYWRIGHT_TIMED_RUN_STEP_NAMES) {
    const step = action.runs.steps?.find(s => s.name === stepName);
    if (!step) {
      errors.push(
        `${SETUP_PLAYWRIGHT_ACTION_PATH} is missing step "${stepName}"`
      );
      continue;
    }
    const run = String(step.run ?? '');
    if (!SHELL_TIMEOUT_RE.test(run)) {
      errors.push(
        `${SETUP_PLAYWRIGHT_ACTION_PATH} step "${stepName}" must wrap installs with timeout --preserve-status $PLAYWRIGHT_SETUP_STEP_TIMEOUT (${CI_PLAYWRIGHT_SETUP_STEP_TIMEOUT_MINUTES}m default)`
      );
    }
  }

  const install = action.runs.steps?.find(
    s => s.name === 'Install Playwright (Chromium)'
  );
  if (install?.run && !/for attempt in 1 2 3/u.test(String(install.run))) {
    errors.push(
      `${SETUP_PLAYWRIGHT_ACTION_PATH} Install Playwright (Chromium) must retry downloads before failing`
    );
  }

  const ciPath = resolve(repoRoot, CI_WORKFLOW_PATH);
  const ci =
    /** @type {{ jobs: Record<string, { steps?: Array<{ name?: string, 'timeout-minutes'?: number, uses?: string }> }> }} */ (
      yamlLoad(readFileSync(ciPath, 'utf8'))
    );
  const remaining = ci.jobs[REMAINING_SHARDS_JOB];
  const playwrightStep = remaining?.steps?.find(
    s => s.name === REMAINING_PLAYWRIGHT_STEP
  );
  if (!playwrightStep) {
    errors.push(
      `${CI_WORKFLOW_PATH} job ${REMAINING_SHARDS_JOB} is missing "${REMAINING_PLAYWRIGHT_STEP}"`
    );
  } else if (
    playwrightStep['timeout-minutes'] !==
    CI_PLAYWRIGHT_SETUP_STEP_TIMEOUT_MINUTES
  ) {
    errors.push(
      `${CI_WORKFLOW_PATH} ${REMAINING_SHARDS_JOB} "${REMAINING_PLAYWRIGHT_STEP}" timeout-minutes must be ${CI_PLAYWRIGHT_SETUP_STEP_TIMEOUT_MINUTES}`
    );
  }

  return errors;
}
