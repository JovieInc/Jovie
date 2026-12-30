/**
 * Lane admission on top of #30276's cross-family parser (JOV-18433 / JOV-18479).
 * Verdicts come only from evaluateCrossFamilyReviewGate. This module adds the
 * in-flight hold so enqueue cannot race a review that has not finished.
 *
 * Codex (chatgpt-codex-connector) posts a summary comment and a COMMENTED
 * review. Neither is a #30276 APPROVE: no native APPROVED state, and no
 * cross-family-review/v1 attestation. Those signals hold; they do not admit.
 */
import { isAgentPullRequest } from './agent-pr-review.mjs';
import {
  evaluateCrossFamilyReviewGate,
  normalizeReviewerLogin,
} from './cross-family-review.mjs';

const CODEX_STATE_RE = /<!--\s*codex-review-state:v1\s+(\{[\s\S]*?\})\s*-->/i;
const CODEX_TRIGGER_RE = /@codex\s+review\b/i;
const SHA40 = /^[0-9a-f]{40}$/i;

/**
 * @param {string} body
 * @returns {{ commitSha: string, status: string } | null}
 */
export function parseCodexReviewState(body = '') {
  const match = String(body ?? '').match(CODEX_STATE_RE);
  if (!match) return null;
  try {
    const raw = JSON.parse(match[1]);
    const review = raw?.code_review ?? {};
    const commitSha = String(review.commit_sha ?? '').toLowerCase();
    const status = String(review.status ?? '').toLowerCase();
    if (!status) return null;
    return { commitSha, status };
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   headSha: string,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, user?: { login?: string }, body?: string }>,
 *   prBody?: string,
 * }} input
 */
export function crossFamilyReviewInFlight(input) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  const body = String(input.prBody ?? '');
  if (/^\s*Review-pending:/im.test(body)) return true;

  let latestCodex = null;
  let latestCodexAt = 0;
  let triggerAt = 0;
  for (const comment of input.comments ?? []) {
    const text = String(comment?.body ?? '');
    // Codex edits one summary comment in place, so createdAt stays at the
    // first review. Use updatedAt when present or a later @codex review
    // would look newer than a finished summary and hold forever.
    const at =
      Date.parse(String(comment.updatedAt ?? comment.createdAt ?? '')) || 0;
    const login = normalizeReviewerLogin(comment.authorLogin ?? '');
    if (login === 'chatgpt-codex-connector') {
      const state = parseCodexReviewState(text);
      if (
        state &&
        (!state.commitSha ||
          state.commitSha === headSha ||
          headSha.startsWith(state.commitSha))
      ) {
        if (at >= latestCodexAt) {
          latestCodex = state;
          latestCodexAt = at;
        }
      }
    }
    const triggerAtCandidate = Date.parse(String(comment.createdAt ?? '')) || 0;
    if (CODEX_TRIGGER_RE.test(text) && triggerAtCandidate >= triggerAt) {
      triggerAt = triggerAtCandidate;
    }
  }
  if (latestCodex?.status === 'running') return true;
  if (triggerAt && (!latestCodex || latestCodexAt < triggerAt)) return true;
  if (
    triggerAt &&
    latestCodex &&
    latestCodex.status !== 'completed' &&
    latestCodexAt >= triggerAt
  ) {
    return true;
  }
  return false;
}

/**
 * @param {{
 *   pr?: { headRefName?: string, body?: string, authorLogin?: string },
 *   headSha: string,
 *   commitMessage?: string,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
 * }} input
 */
export function evaluateCrossFamilyLaneAdmission(input) {
  const pr = input.pr ?? {};
  const headSha = String(input.headSha ?? '').toLowerCase();
  if (!isAgentPullRequest(pr)) {
    return { allowed: true, reason: 'non-agent-pr' };
  }
  if (!SHA40.test(headSha)) {
    return { allowed: false, reason: 'missing-or-invalid-head-sha' };
  }
  if (
    crossFamilyReviewInFlight({
      headSha,
      comments: input.comments,
      reviews: input.reviews,
      prBody: pr.body,
    })
  ) {
    return { allowed: false, reason: 'cross-family-review-in-flight' };
  }
  const gate = evaluateCrossFamilyReviewGate({
    pr,
    headSha,
    commitMessage: input.commitMessage,
    commentBodies: (input.comments ?? []).map(comment => ({
      body: comment.body ?? '',
      authorLogin: comment.authorLogin ?? '',
      createdAt: comment.createdAt ?? '',
    })),
    reviews: input.reviews ?? [],
  });
  if (gate.ok) {
    return { allowed: true, reason: gate.reason, gate };
  }
  return { allowed: false, reason: gate.reason, gate };
}
