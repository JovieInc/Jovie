/**
 * CI failure classes as a check-name + regex table (JOV-17530). The labels
 * match Summer's System-1 triage routes, so Summer can run this table before
 * its classifier and send the model only what no rule settles.
 *
 * Precedence is the table order: a production incident outranks everything,
 * runner faults outrank the generic code-failure signals they also print, and
 * the evidence-free hold runs last.
 */

import { matchRules } from './rules-first-decision.mjs';

export const CI_FAILURE_LABELS = /** @type {const} */ ([
  'escalate-incident',
  'pr-metadata-fix',
  'rerun-or-ci-owner',
  'lanes-repair',
  'hold-need-more-evidence',
]);

/** @typedef {(typeof CI_FAILURE_LABELS)[number]} CiFailureLabel */
/** @typedef {{ workflow: string, job: string, step: string, log: string }} CiFailureSignal */

const CODE_ASSERTION = /\bAssertionError\b|\berror TS\d{4}:/;

/** Lines that say a step failed without saying why. */
const GENERIC_FAILURE_LINE = [
  /^##\[error\]Process completed with exit code \d+\.?$/,
  /^r?ocess completed with exit code \d+\.?$/,
  /^ELIFECYCLE\s+Command failed with exit code \d+\.?$/,
  /^##\[error\]The operation was canceled\.?$/,
];
/** Runner bookkeeping that mentions credentials or failure words harmlessly. */
const RUNNER_NOISE =
  /git config|git submodule|extraheader|sshCommand|includeIf|safe\.directory|Cleaning up orphan|Post job cleanup|##\[(?:start|end)-action|##\[(?:group|endgroup)\]|fail-fast|continue-on-error|if-no-files-found/i;
const FAILURE_EVIDENCE =
  /error|fail|✗|✘|×|exception|assert|ERR_|fatal|panic|timed out|timeout|not found|denied|drift|exit [1-9]|Please run the following command/i;

/** @param {string} log */
function hasCauseEvidence(log) {
  return log.split('\n').some(raw => {
    const line = raw.trim();
    if (line === '' || RUNNER_NOISE.test(line)) return false;
    if (GENERIC_FAILURE_LINE.some(pattern => pattern.test(line))) return false;
    return FAILURE_EVIDENCE.test(line);
  });
}

/** @type {readonly import('./rules-first-decision.mjs').DecisionRule<CiFailureSignal, CiFailureLabel>[]} */
export const CI_FAILURE_RULES = [
  {
    id: 'production-unavailable',
    label: 'escalate-incident',
    note: 'Production Continuity Guard reports production unavailable.',
    test: ({ log }) => /##\[error\]\s*Production is unavailable\b/.test(log),
  },
  {
    id: 'customer-changelog-guard',
    label: 'pr-metadata-fix',
    note: 'The failing step is the customer changelog decision guard.',
    test: ({ step }) => /\bcustomer changelog decision\b/i.test(step),
  },
  {
    id: 'git-credential-fetch',
    label: 'rerun-or-ci-owner',
    note: 'git could not authenticate to GitHub; no code assertion.',
    test: ({ log }) =>
      /fatal: could not read (?:Username|Password) for 'https:\/\/github\.com'/.test(
        log
      ) && !CODE_ASSERTION.test(log),
  },
  {
    id: 'playwright-browsers-missing',
    label: 'rerun-or-ci-owner',
    note: 'Playwright browsers are not installed on the runner; no code assertion.',
    test: ({ log }) =>
      /Please run the following command to download new browsers|Executable doesn't exist at \S*ms-playwright/.test(
        log
      ) && !CODE_ASSERTION.test(log),
  },
  {
    id: 'assertion-error',
    label: 'lanes-repair',
    note: 'A test assertion failed.',
    test: ({ log }) => /\bAssertionError\b/.test(log),
  },
  {
    id: 'typescript-error',
    label: 'lanes-repair',
    note: 'TypeScript reported a compile error.',
    test: ({ log }) => /\berror TS\d{4}:/.test(log),
  },
  {
    id: 'pnpm-named-script-failed',
    label: 'lanes-repair',
    note: 'pnpm names the workspace script that failed.',
    test: ({ log }) =>
      /ERR_PNPM_RECURSIVE_(?:RUN|EXEC)_FIRST_FAIL\s+\S/.test(log),
  },
  {
    id: 'source-guard-script-contracts',
    label: 'lanes-repair',
    note: 'The source-guard script contracts exited non-zero.',
    test: ({ log }) =>
      /\[source-guards\] script-contracts: exit [1-9]/.test(log),
  },
  {
    id: 'biome-check-errors',
    label: 'lanes-repair',
    note: 'Biome reported lint or format errors.',
    test: ({ log }) =>
      /Some errors were emitted while running checks/.test(log),
  },
  {
    id: 'checked-in-drift',
    label: 'lanes-repair',
    note: 'A checked-in artifact drifted from its source.',
    test: ({ log }) => /\b(?:drift error|drifted from)\b/i.test(log),
  },
  {
    id: 'no-cause-visible',
    label: 'hold-need-more-evidence',
    note: 'The log shows setup, cleanup or a bare exit code with no cause.',
    test: ({ log }) => !hasCauseEvidence(log),
  },
];

/**
 * Parse Summer's compact CI signal ("WORKFLOW: ... FAILED STEP: ... LOG TAIL").
 * @param {string} text
 * @returns {CiFailureSignal}
 */
export function parseCiFailureSignal(text) {
  const header = (/** @type {string} */ name) =>
    new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(text)?.[1]?.trim() ?? '';
  const tail = /^LOG TAIL[^\n]*\n([\s\S]*)$/m.exec(text);
  return {
    workflow: header('WORKFLOW'),
    job: header('JOB'),
    step: header('FAILED STEP'),
    log: tail ? tail[1] : text,
  };
}

/** @param {CiFailureSignal} signal */
export function classifyCiFailure(signal) {
  return matchRules(CI_FAILURE_RULES, signal);
}
