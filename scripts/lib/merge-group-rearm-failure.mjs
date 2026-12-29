// Rearm failures: a token that cannot call enqueuePullRequest names the PR
// and fails the step instead of reading as success (split out of
// merge-group-victim-rearm.mjs for the size-500 budget).
import { appendFileSync } from 'node:fs';

function fail(message) {
  throw new Error(`merge-group-victim-rearm: ${message}`);
}

function errorText(error) {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object') return '';
  return ['message', 'stderr', 'stdout']
    .map(key => {
      const value = error[key];
      if (typeof value === 'string') return value;
      if (value instanceof Uint8Array)
        return Buffer.from(value).toString('utf8');
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

export function isIntegrationPermissionDenied(error) {
  return /resource not accessible by integration/i.test(errorText(error));
}

export function assertPullNumber(prNumber) {
  if (!Number.isSafeInteger(prNumber) || prNumber < 1) {
    fail('pr number is missing');
  }
  return prNumber;
}

export class RearmPermissionError extends Error {
  /**
   * @param {number} prNumber
   * @param {unknown} [cause]
   */
  constructor(prNumber, cause) {
    const number = assertPullNumber(prNumber);
    const detail = `Rearm of #${number} denied: Resource not accessible by integration (enqueuePullRequest)`;
    super(`::error::${detail}`, cause === undefined ? undefined : { cause });
    this.name = 'RearmPermissionError';
    /** @type {'ENQUEUE_PERMISSION_DENIED'} */
    this.code = 'ENQUEUE_PERMISSION_DENIED';
    /** @type {number} */
    this.prNumber = number;
    /** @type {string} */
    this.annotation = `::error::${detail}`;
    /** @type {string} */
    this.summary = detail;
  }
}

/** @param {number} prNumber @param {unknown} [cause] */
export function permissionDeniedRearm(prNumber, cause) {
  return new RearmPermissionError(prNumber, cause);
}

/** @returns {1} the step always fails; permission denials are annotated */
export function surfaceRearmFailure(error, { writeError, writeSummary }) {
  if (error instanceof RearmPermissionError) {
    writeError(error.annotation);
    writeSummary(error.summary);
    return 1;
  }
  writeError(error instanceof Error ? error.message : String(error));
  return 1;
}

/**
 * @param {unknown} error
 * @param {{
 *   env?: { GITHUB_STEP_SUMMARY?: string },
 *   stderr?: { write(line: string): void },
 *   appendFile?: (path: string, data: string) => void,
 * }} [io]
 */
export function commitRearmFailure(
  error,
  {
    env = process.env,
    stderr = process.stderr,
    appendFile = appendFileSync,
  } = {}
) {
  return surfaceRearmFailure(error, {
    writeError(line) {
      stderr.write(line.endsWith('\n') ? line : `${line}\n`);
    },
    writeSummary(line) {
      const summaryPath = env.GITHUB_STEP_SUMMARY;
      if (!summaryPath) return;
      appendFile(summaryPath, line.endsWith('\n') ? line : `${line}\n`);
    },
  });
}
