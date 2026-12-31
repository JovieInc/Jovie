/**
 * Capy cross-family review rule on top of #30276's parser (JOV-18433 / JOV-18479).
 * The required check `Capy Cross-Family Review` and merge-queue enroll
 * controllers both call this module.
 *
 * Codex (chatgpt-codex-connector) posts a summary comment and a COMMENTED
 * review. Capy posts a COMMENTED review. The check accepts an exact-head
 * capy-ai[bot] review only when it has no findings and names a non-Grok
 * model. GitHub APPROVE is not required. Codex is not an accepted reviewer
 * and is not a fallback.
 *
 * Capy login `capy-ai` comes from repo config:
 * scripts/lib/skill-pack-review-gate.mjs AGENT_REVIEWER = 'capy-ai[bot]'
 * scripts/lib/auto-ready-provenance.mjs CAPY_PR_AUTHOR = 'capy-ai[bot]'
 *
 * There is no warn-only mode and no override flag. A hold fails the check.
 */
import { isAgentPullRequest, modelFamily } from './agent-pr-review.mjs';
import {
  evaluateCrossFamilyReviewGate,
  latestChangesRequestedOnHead,
  normalizeReviewerLogin,
  resolveWriterFamily,
} from './cross-family-review.mjs';

const CODEX_STATE_RE = /<!--\s*codex-review-state:v1\s+(\{[\s\S]*?\})\s*-->/i;
const CODEX_TRIGGER_RE = /@codex\s+review\b/i;
const CAPY_TRIGGER_RE = /@capy\s+review\b/i;
const CAPY_ADVISORY_RE = /Advisory review by ([^,]+), a Capy agent/i;
const REVIEWER_MODEL_RE = /^\s*Reviewer-model:\s*(.+)\s*$/im;
const CAPY_SKILL_PACK_RE =
  /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const ATTESTATION_RE = /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_BADGE_RE =
  /<!--\s*capy-badge:start\s*-->[\s\S]*?<!--\s*capy-badge:end\s*-->/gi;
const CAPY_NO_ISSUES_RE = /(?:^|\n)\s*Capy found no issues\.?\s*(?:\n|$)/i;
const CAPY_FINDINGS_RE =
  /found \d+ potential issues?|left \d+ notes?|needs a change|not approved yet|verdict:\s*not approved/i;
const SHA40 = /^[0-9a-f]{40}$/i;
const KNOWN_REVIEWER_FAMILIES = new Set([
  'anthropic',
  'openai',
  'google',
  'zai',
  'moonshotai',
  'cursor',
  'xai',
]);

/** Proven Capy review-bot login from repo config, not a guessed identity. */
export const CAPY_REVIEWER_LOGIN = 'capy-ai';

/** Lane admission accepts only Capy. Codex is not a fallback. */
export const LANE_CROSS_FAMILY_REVIEWER_LOGINS = Object.freeze([
  CAPY_REVIEWER_LOGIN,
]);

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

/** @param {string} login */
export function isCapyReviewerLogin(login) {
  return normalizeReviewerLogin(login) === CAPY_REVIEWER_LOGIN;
}

/**
 * Model names Capy actually posts: advisory prose, skill-pack receipt, or a
 * #30276 attestation reviewerModel. "Capy found no issues" names no model.
 * @param {string} body
 */
export function parseCapyReviewModel(body = '') {
  const text = String(body ?? '');
  const advisory = text.match(CAPY_ADVISORY_RE);
  if (advisory?.[1]?.trim()) return advisory[1].trim();
  const reviewerModel = text.match(REVIEWER_MODEL_RE)?.[1]?.trim();
  if (reviewerModel) return reviewerModel;
  const receipt = text.match(CAPY_SKILL_PACK_RE);
  if (receipt) {
    try {
      const model = String(JSON.parse(receipt[1])?.reviewer ?? '').trim();
      if (model) return model;
    } catch {
      /* malformed receipt names no model */
    }
  }
  const attestation = text.match(ATTESTATION_RE);
  if (attestation) {
    try {
      const model = String(
        JSON.parse(attestation[1])?.reviewerModel ?? ''
      ).trim();
      if (model) return model;
    } catch {
      /* malformed attestation names no model */
    }
  }
  return '';
}

/** @param {string} body */
export function stripCapyReviewBadge(body = '') {
  return String(body ?? '')
    .replace(CAPY_BADGE_RE, '')
    .trim();
}

/** @param {string} body */
export function capyReviewHasFindings(body = '') {
  return CAPY_FINDINGS_RE.test(stripCapyReviewBadge(body));
}

/**
 * Live Capy no-findings reviews say "Capy found no issues." A COMMENTED
 * review without that sentence is treated as findings.
 * @param {string} body
 */
export function capyReviewHasNoFindings(body = '') {
  const text = stripCapyReviewBadge(body);
  if (!text || capyReviewHasFindings(text)) return false;
  return CAPY_NO_ISSUES_RE.test(text);
}

/**
 * Unresolved Capy inline review threads pinned to the enrollee head.
 * @param {Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string }> | undefined} threads
 * @param {string} headSha
 */
export function capyUnresolvedThreadsOnHead(threads, headSha) {
  const head = String(headSha ?? '').toLowerCase();
  for (const thread of threads ?? []) {
    if (thread?.isResolved || thread?.isOutdated) continue;
    const oid = String(thread.commitOid ?? '').toLowerCase();
    if (oid && oid !== head) continue;
    if (isCapyReviewerLogin(thread.authorLogin ?? '')) return true;
  }
  return false;
}

/**
 * @param {string} model
 * @param {string} writerFamily
 */
export function capyModelAdmission(model, writerFamily) {
  const name = String(model ?? '').trim();
  if (!name) return { ok: false, reason: 'capy-review-model-missing' };
  const family = modelFamily(name);
  if (!family || !KNOWN_REVIEWER_FAMILIES.has(family)) {
    return { ok: false, reason: 'capy-review-model-unverifiable' };
  }
  if (family === 'xai' || /grok|xai/i.test(name)) {
    return { ok: false, reason: 'capy-review-grok-model' };
  }
  if (family === writerFamily) {
    return { ok: false, reason: 'same-family' };
  }
  return { ok: true, family, model: name };
}

function latestCapyReviewAt(reviews) {
  let latest = 0;
  for (const review of reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    const at = Date.parse(String(review.submitted_at ?? '')) || 0;
    if (at > latest) latest = at;
  }
  return latest;
}

/**
 * @param {{
 *   headSha: string,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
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
  let capyTriggerAt = 0;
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
    if (CAPY_TRIGGER_RE.test(text) && triggerAtCandidate >= capyTriggerAt) {
      capyTriggerAt = triggerAtCandidate;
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
  if (capyTriggerAt && latestCapyReviewAt(input.reviews) < capyTriggerAt) {
    return true;
  }
  return false;
}

function capyBodies(input) {
  const bodies = [];
  for (const review of input.reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    bodies.push(String(review.body ?? ''));
  }
  for (const comment of input.comments ?? []) {
    if (!isCapyReviewerLogin(comment?.authorLogin ?? '')) continue;
    bodies.push(String(comment.body ?? ''));
  }
  return bodies;
}

function capyApprovalHolds(input, writerFamily) {
  const models = capyBodies(input).map(parseCapyReviewModel).filter(Boolean);
  if (models.length === 0) {
    return { allowed: false, reason: 'capy-review-model-missing' };
  }
  for (const model of models) {
    const verdict = capyModelAdmission(model, writerFamily);
    if (!verdict.ok) return { allowed: false, reason: verdict.reason };
  }
  return null;
}

function evaluateCapyExactHeadReview(input, writerFamily) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  /** @type {null | { state?: string, submitted_at?: string, body?: string }} */
  let latest = null;
  for (const review of input.reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    const state = String(review.state ?? '').toUpperCase();
    if (state !== 'APPROVED' && state !== 'COMMENTED') continue;
    if (String(review.commit_id ?? '').toLowerCase() !== headSha) continue;
    if (
      !latest ||
      (Date.parse(review.submitted_at ?? '') || 0) >=
        (Date.parse(latest.submitted_at ?? '') || 0)
    ) {
      latest = review;
    }
  }
  if (!latest) return null;
  const state = String(latest.state ?? '').toUpperCase();
  if (
    capyReviewHasFindings(latest.body ?? '') ||
    (state === 'COMMENTED' && !capyReviewHasNoFindings(latest.body ?? ''))
  ) {
    return { allowed: false, reason: 'capy-review-has-findings' };
  }
  const model = parseCapyReviewModel(latest.body ?? '');
  const verdict = capyModelAdmission(model, writerFamily);
  if (!verdict.ok) return { allowed: false, reason: verdict.reason };
  const changeRequest = latestChangesRequestedOnHead(input.reviews, headSha);
  if (changeRequest) {
    const crAt = Date.parse(changeRequest.submitted_at ?? '');
    const appAt = Date.parse(String(latest.submitted_at ?? ''));
    if (!Number.isFinite(appAt) || crAt >= appAt) {
      return {
        allowed: false,
        reason: 'request-changes-newer-than-approval',
      };
    }
  }
  return {
    allowed: true,
    reason: 'cross-family-capy-native-review',
    reviewerModel: verdict.model,
    reviewerFamily: verdict.family,
  };
}

/**
 * @param {{
 *   pr?: { headRefName?: string, body?: string, authorLogin?: string },
 *   headSha: string,
 *   commitMessage?: string,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
 *   reviewThreads?: Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string }>,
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
  if (capyUnresolvedThreadsOnHead(input.reviewThreads, headSha)) {
    return { allowed: false, reason: 'capy-unresolved-review-thread' };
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
    allowReviewerLogins: LANE_CROSS_FAMILY_REVIEWER_LOGINS,
  });
  const writerFamily = resolveWriterFamily({
    body: pr.body,
    commitMessage: input.commitMessage,
  }).family;
  if (gate.ok) {
    if (!isCapyReviewerLogin(gate.approval?.authorLogin ?? '')) {
      return {
        allowed: false,
        reason: 'no-valid-cross-family-review',
        gate,
      };
    }
    const hold = capyApprovalHolds(input, writerFamily);
    if (hold) return { ...hold, gate };
    return { allowed: true, reason: gate.reason, gate };
  }
  if (
    gate.reason === 'no-valid-cross-family-review' ||
    gate.reason === 'request-changes-newer-than-approval'
  ) {
    const capy = evaluateCapyExactHeadReview(input, writerFamily);
    if (capy) return { ...capy, gate };
  }
  return { allowed: false, reason: gate.reason, gate };
}
