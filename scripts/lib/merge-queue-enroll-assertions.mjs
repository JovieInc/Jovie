/**
 * Enrollment assertions for merge-queue-backend (JOV-18479).
 */
import { assertNeonCrossFamilyEnrollment } from './neon-cross-family-receipt.mjs';

/**
 * @param {object} state
 * @param {string} expectedHeadOid
 * @param {{
 *   backendError: (code: string, message: string, details?: object) => Error,
 *   hardHoldLabels: (state: object) => string[],
 * }} deps
 */
export function assertEnrollCandidate(state, expectedHeadOid, deps) {
  const { backendError, hardHoldLabels } = deps;
  if (state.state !== 'OPEN' || state.isDraft !== false) {
    throw backendError(
      'ineligible_pull_request',
      `PR #${state.number} must be open and ready for review before enrollment`
    );
  }
  if (state.baseRefName !== 'main') {
    throw backendError(
      'non_main_base',
      `PR #${state.number} targets ${state.baseRefName ?? 'an unknown base'}, not main; auto-merge and enqueue are refused (a stacked child would merge into its parent branch)`
    );
  }
  if (state.headRefOid.toLowerCase() !== expectedHeadOid) {
    throw backendError(
      'head_changed',
      `PR #${state.number} head changed from ${expectedHeadOid} to ${state.headRefOid}`
    );
  }
  const heldLabels = hardHoldLabels(state);
  if (heldLabels.length > 0) {
    throw backendError(
      'held_pull_request',
      `PR #${state.number} is held by ${heldLabels.join(', ')}`,
      { labels: heldLabels }
    );
  }
}

/**
 * @param {object} state
 * @param {string} expectedHeadOid
 * @param {{
 *   runner: (args: unknown) => Promise<{ code: number, stdout: string, stderr: string }>,
 *   repository: string,
 *   backendError: (code: string, message: string, details?: object) => Error,
 *   hardHoldLabels: (state: object) => string[],
 *   runGhJson: (runner: unknown, args: string[], description: string) => Promise<unknown>,
 *   parseRepositorySlug: (repository: string) => { owner: string, name: string },
 * }} deps
 */
export async function assertEnrollCandidateForEnqueue(
  state,
  expectedHeadOid,
  deps
) {
  assertEnrollCandidate(state, expectedHeadOid, deps);
  await assertNeonCrossFamilyEnrollment({
    runner: deps.runner,
    repository: deps.repository,
    state,
    expectedHeadOid,
    runGhJson: deps.runGhJson,
    parseRepositorySlug: deps.parseRepositorySlug,
    backendError: deps.backendError,
  });
}
