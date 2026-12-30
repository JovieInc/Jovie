/**
 * Neon cross-family review receipts posted on agent PRs (JOV-18433 / JOV-18479).
 * Fail-closed lane admission: merge queue writers must not enqueue without an
 * exact-head APPROVE from the pinned Neon reviewer seat.
 */
import { isAgentPullRequest } from './agent-pr-review.mjs';

export const NEON_CROSS_FAMILY_REVIEWER_AGENT_ID =
  'bc-3e5ffc78-67d3-5ac2-b11b-ec127392d4a0';
export const NEON_CROSS_FAMILY_REVIEWER_AGENT_PREFIX = 'bc-3e5ffc78';
export const NEON_CROSS_FAMILY_REVIEWER_MODEL = 'gemini-4-neon';

const SHA40 = /^[0-9a-f]{40}$/i;
const RECEIPT_MARKER = /cross-family review receipt/i;
const VERDICT_INLINE =
  /(?:^|\n)-\s*\*\*Verdict:\*\*\s*`?(APPROVE|REQUEST_CHANGES)`?/im;
const VERDICT_TITLE =
  /cross-family review receipt\s*[—-]\s*`?(APPROVE|REQUEST_CHANGES)`?/i;
const HEAD_REVIEWED =
  /-\s*\*\*(?:Reviewed head SHA|Exact head SHA):\*\*\s*`?([0-9a-f]{40})`?/i;
const REVIEWER_AGENT = /-\s*\*\*Reviewer-agent:\*\*\s*`?(bc-[0-9a-f-]{36})`?/i;
const REVIEWER_MODEL_LINE = /-\s*\*\*Reviewer:\*\*\s*`?(gemini-4-neon)`?/i;
const IN_FLIGHT_MARKERS = [
  /cross-family review\s*\(gemini neon\)/i,
  /\*\*Reviewer-model:\*\*\s*gemini-4-neon/i,
  /cross-family review dispatched/i,
  /neon cross-family review in progress/i,
];

/**
 * @param {string} body
 * @returns {{ verdict: string, headSha: string, reviewerAgentId?: string, reviewerModel?: string } | null}
 */
export function parseNeonCrossFamilyReceipt(body = '') {
  const text = String(body ?? '');
  if (!RECEIPT_MARKER.test(text)) return null;
  const verdict =
    text.match(VERDICT_TITLE)?.[1] ?? text.match(VERDICT_INLINE)?.[1] ?? '';
  const headSha = text.match(HEAD_REVIEWED)?.[1] ?? '';
  if (!verdict || !SHA40.test(headSha)) return null;
  const reviewerAgentId = text.match(REVIEWER_AGENT)?.[1]?.toLowerCase();
  const reviewerModel = text.match(REVIEWER_MODEL_LINE)?.[1]?.toLowerCase();
  return {
    verdict: String(verdict).toUpperCase(),
    headSha: headSha.toLowerCase(),
    ...(reviewerAgentId ? { reviewerAgentId } : {}),
    ...(reviewerModel ? { reviewerModel } : {}),
  };
}

/**
 * @param {{ reviewerAgentId?: string, reviewerModel?: string }} parsed
 */
export function isPinnedNeonSeatReceipt(parsed) {
  if (!parsed) return false;
  const agentId = String(parsed.reviewerAgentId ?? '').toLowerCase();
  if (
    agentId &&
    agentId.startsWith(NEON_CROSS_FAMILY_REVIEWER_AGENT_PREFIX.toLowerCase())
  ) {
    return true;
  }
  if (
    !agentId &&
    String(parsed.reviewerModel ?? '').toLowerCase() ===
      NEON_CROSS_FAMILY_REVIEWER_MODEL
  ) {
    return true;
  }
  return false;
}

/**
 * @param {Array<{ body?: string, createdAt?: string, updatedAt?: string }>} comments
 */
export function listPinnedNeonReceipts(comments) {
  /** @type {Array<{ verdict: string, headSha: string, createdAt: string }>} */
  const rows = [];
  for (const comment of comments ?? []) {
    const parsed = parseNeonCrossFamilyReceipt(comment?.body ?? '');
    if (!parsed || !isPinnedNeonSeatReceipt(parsed)) continue;
    rows.push({
      verdict: parsed.verdict,
      headSha: parsed.headSha,
      createdAt: String(comment.createdAt ?? comment.updatedAt ?? ''),
    });
  }
  return rows.sort(
    (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
  );
}

/**
 * @param {{
 *   headSha: string,
 *   headCommittedAt?: string,
 *   comments?: Array<{ body?: string, createdAt?: string, updatedAt?: string }>,
 *   prBody?: string,
 * }} input
 */
export function neonCrossFamilyReviewInFlight(input) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  const committedMs = Date.parse(String(input.headCommittedAt ?? ''));
  const body = String(input.prBody ?? '');
  if (
    /^\s*Review-pending:/im.test(body) &&
    /cross-family|neon|review/i.test(body)
  ) {
    return true;
  }
  for (const comment of input.comments ?? []) {
    const text = String(comment?.body ?? '');
    const atMs = Date.parse(
      String(comment.createdAt ?? comment.updatedAt ?? '')
    );
    if (
      Number.isFinite(committedMs) &&
      Number.isFinite(atMs) &&
      atMs < committedMs
    ) {
      continue;
    }
    if (text.includes(headSha) && IN_FLIGHT_MARKERS.some(rx => rx.test(text))) {
      const receipt = parseNeonCrossFamilyReceipt(text);
      if (!receipt || receipt.headSha !== headSha) return true;
    }
    if (IN_FLIGHT_MARKERS.some(rx => rx.test(text))) {
      const receipt = parseNeonCrossFamilyReceipt(text);
      if (!receipt) return true;
    }
  }
  return false;
}

/**
 * @param {{
 *   pr?: { headRefName?: string, body?: string, authorLogin?: string },
 *   headSha: string,
 *   headCommittedAt?: string,
 *   comments?: Array<{ body?: string, createdAt?: string, updatedAt?: string }>,
 * }} input
 */
export function evaluateNeonCrossFamilyLaneAdmission(input) {
  const pr = input.pr ?? {};
  const headSha = String(input.headSha ?? '').toLowerCase();
  if (!isAgentPullRequest(pr)) {
    return { allowed: true, reason: 'non-agent-pr' };
  }
  if (!SHA40.test(headSha)) {
    return { allowed: false, reason: 'neon-cross-family-invalid-head' };
  }
  const receipts = listPinnedNeonReceipts(input.comments ?? []);
  const latest = receipts.at(-1) ?? null;
  const inFlight = neonCrossFamilyReviewInFlight({
    headSha,
    headCommittedAt: input.headCommittedAt,
    comments: input.comments,
    prBody: pr.body,
  });
  if (!latest) {
    if (inFlight) {
      return { allowed: false, reason: 'neon-cross-family-review-in-flight' };
    }
    return { allowed: false, reason: 'neon-cross-family-receipt-missing' };
  }
  if (latest.headSha !== headSha) {
    if (inFlight) {
      return { allowed: false, reason: 'neon-cross-family-review-in-flight' };
    }
    return { allowed: false, reason: 'neon-cross-family-receipt-stale' };
  }
  if (latest.verdict !== 'APPROVE') {
    return { allowed: false, reason: 'neon-cross-family-request-changes' };
  }
  return { allowed: true, reason: 'neon-cross-family-approved' };
}
