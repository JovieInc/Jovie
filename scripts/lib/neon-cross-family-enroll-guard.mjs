/**
 * Merge-queue enrollment guard for Neon cross-family receipts (JOV-18479).
 */
import { evaluateNeonCrossFamilyLaneAdmission } from './neon-cross-family-receipt.mjs';

/**
 * @param {{
 *   runner: (args: unknown) => Promise<{ code: number, stdout: string, stderr: string }>,
 *   repository: string,
 *   number: number | string,
 *   runGhJson: (runner: unknown, args: string[], description: string) => Promise<unknown>,
 *   parseRepositorySlug: (repository: string) => { owner: string, name: string },
 * }} input
 */
export async function fetchPullRequestIssueComments({
  runner,
  repository,
  number,
  runGhJson,
  parseRepositorySlug,
}) {
  const { owner, name } = parseRepositorySlug(repository);
  const description = `reading issue comments for PR #${number}`;
  const payload = await runGhJson(
    runner,
    [
      'api',
      `repos/${owner}/${name}/issues/${number}/comments`,
      '--paginate',
      '--slurp',
    ],
    description
  );
  const rows = Array.isArray(payload) ? payload.flat() : [];
  return rows.map(comment => ({
    body: String(comment?.body ?? ''),
    createdAt: String(comment?.created_at ?? comment?.createdAt ?? ''),
  }));
}

/**
 * @param {{
 *   runner: (args: unknown) => Promise<{ code: number, stdout: string, stderr: string }>,
 *   repository: string,
 *   state: { headRefName?: string, body?: string, authorLogin?: string, number?: number },
 *   expectedHeadOid: string,
 *   runGhJson: (runner: unknown, args: string[], description: string) => Promise<unknown>,
 *   parseRepositorySlug: (repository: string) => { owner: string, name: string },
 *   backendError: (code: string, message: string, details?: object) => Error,
 * }} input
 */
export async function assertNeonCrossFamilyEnrollment({
  runner,
  repository,
  state,
  expectedHeadOid,
  runGhJson,
  parseRepositorySlug,
  backendError,
}) {
  const prNumber = state.number;
  const comments = await fetchPullRequestIssueComments({
    runner,
    repository,
    number: prNumber,
    runGhJson,
    parseRepositorySlug,
  });
  const admission = evaluateNeonCrossFamilyLaneAdmission({
    pr: {
      headRefName: String(state.headRefName ?? ''),
      body: String(state.body ?? ''),
      authorLogin: String(state.authorLogin ?? ''),
    },
    headSha: expectedHeadOid,
    comments,
  });
  if (admission.allowed) return admission;
  throw backendError(
    'neon_cross_family_hold',
    `skip #${prNumber}: ${admission.reason}`,
    { admission }
  );
}
