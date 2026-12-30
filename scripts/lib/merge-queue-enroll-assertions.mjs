/**
 * Enrollment assertions for merge-queue-backend (JOV-18479).
 */
import { evaluateCrossFamilyLaneAdmission } from './cross-family-lane-admission.mjs';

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

async function fetchIssueComments(deps, number) {
  const { owner, name } = deps.parseRepositorySlug(deps.repository);
  const payload = await deps.runGhJson(
    deps.runner,
    [
      'api',
      `repos/${owner}/${name}/issues/${number}/comments`,
      '--paginate',
      '--slurp',
    ],
    `reading issue comments for PR #${number}`
  );
  const rows = Array.isArray(payload) ? payload.flat() : [];
  return rows.map(comment => ({
    body: String(comment?.body ?? ''),
    authorLogin: String(comment?.user?.login ?? ''),
    createdAt: String(comment?.created_at ?? ''),
    updatedAt: String(comment?.updated_at ?? ''),
  }));
}

async function fetchPullReviews(deps, number) {
  const { owner, name } = deps.parseRepositorySlug(deps.repository);
  const payload = await deps.runGhJson(
    deps.runner,
    [
      'api',
      `repos/${owner}/${name}/pulls/${number}/reviews`,
      '--paginate',
      '--slurp',
    ],
    `reading pull request reviews for PR #${number}`
  );
  return Array.isArray(payload) ? payload.flat() : [];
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
  const [comments, reviews] = await Promise.all([
    fetchIssueComments(deps, state.number),
    fetchPullReviews(deps, state.number),
  ]);
  const admission = evaluateCrossFamilyLaneAdmission({
    pr: {
      headRefName: String(state.headRefName ?? ''),
      body: String(state.body ?? ''),
      authorLogin: String(state.authorLogin ?? ''),
    },
    headSha: expectedHeadOid,
    comments,
    reviews,
  });
  if (admission.allowed) return admission;
  throw deps.backendError(
    'cross_family_hold',
    `skip #${state.number}: ${admission.reason}`,
    { admission }
  );
}
