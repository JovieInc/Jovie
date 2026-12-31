/**
 * Bounded Playwright browser setup for merge-queue lanes.
 * Warm paths finish in seconds; a stuck cache restore or download must fail
 * before the 40m ci-fast shard job exhausts the merge queue.
 */

/** Per-step ceiling inside setup-playwright and on workflow Setup Playwright steps. */
export const CI_PLAYWRIGHT_SETUP_STEP_TIMEOUT_MINUTES = 15;

export const SETUP_PLAYWRIGHT_ACTION_PATH =
  '.github/actions/setup-playwright/action.yml';

/** Composite run steps bounded with GNU timeout (composite steps cannot use timeout-minutes). */
export const SETUP_PLAYWRIGHT_TIMED_RUN_STEP_NAMES = [
  'Install Playwright (Chromium)',
  'Install WebKit for mobile signup',
];
