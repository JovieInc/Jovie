/**
 * Capy Cross-Family Review and the merge queue require an exact-head Capy
 * review without findings, with a verified model or the everyday exception.
 * GitHub APPROVE is not required. Codex is not a fallback; there is no override.
 */
import { isAgentPullRequest, modelFamily } from './agent-pr-review.mjs';
import {
  hasCompleteEverydayReviewEvidence,
  readCapyModelDeclarations,
  readCrossFamilyInlineComments,
  readEverydayReviewEvidence,
  readNamedCapyReviewBodies,
} from './cross-family-change-risk.mjs';
import {
  evaluateCrossFamilyReviewGate,
  latestChangesRequestedOnHead,
  normalizeReviewerLogin,
  resolveWriterFamily,
} from './cross-family-review.mjs';

const CODEX_STATE_RE = /<!--\s*codex-review-state:v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_TRIGGER_RE = /@capy\s+review\b/i;
const CAPY_ADVISORY_RE = /Advisory review by ([^,]+), a Capy agent/i;
const REVIEWER_MODEL_RE = /^\s*Reviewer-model:\s*(.+)\s*$/im;
const REVIEWER_FAMILY_RE = /^\s*Reviewer-family:\s*(.+)\s*$/im;
/** Capy subscription reviews when the native model id is not exposed. */
const CAPY_UNAVAILABLE_MODEL_RE =
  /\b(OpenAI|Anthropic|Google|xAI|Z\.?AI|Moonshot(?:\s*AI)?)\s+model,\s*exact\s+ID\s+unavailable\b/i;
const CAPY_SKILL_PACK_RE =
  /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const ATTESTATION_RE = /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_BADGE_RE =
  /<!--\s*capy-badge:start\s*-->[\s\S]*?<!--\s*capy-badge:end\s*-->/gi;
const CAPY_NO_ISSUES_RE = /\bCapy found no issues\b/i;
/** Summary counts potential issues; informational "left N note(s)" is not a finding. */
const CAPY_SUMMARY_FINDINGS_RE =
  /found \d+ potential issues?|needs a change|not approved yet|verdict:\s*not approved/i;
const CAPY_FINDING_MARKER_RE = /<!--\s*capy:finding:[^>]+\s*-->/i;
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

/** @param {string} body @returns {{ commitSha: string, status: string } | null} */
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
 * @param {string} familyWord Matched provider name from Capy unavailable prose.
 */
function capyUnavailableModelSlug(familyWord) {
  const normalized = String(familyWord ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (normalized === 'openai') return 'vercel-ai-gateway/openai';
  if (normalized === 'anthropic') return 'vercel-ai-gateway/anthropic';
  if (normalized === 'google') return 'vercel-ai-gateway/google';
  if (normalized === 'xai') return 'vercel-ai-gateway/xai';
  if (normalized === 'zai' || normalized === 'z.ai')
    return 'vercel-ai-gateway/zai';
  if (normalized === 'moonshot' || normalized === 'moonshotai') {
    return 'vercel-ai-gateway/moonshotai';
  }
  return '';
}

/** @param {string} body */
export function parseCapyReviewModel(body = '') {
  const text = String(body ?? '');
  const advisory = text.match(CAPY_ADVISORY_RE);
  if (advisory?.[1]?.trim()) return advisory[1].trim();
  const reviewerModel = text.match(REVIEWER_MODEL_RE)?.[1]?.trim();
  if (reviewerModel) return reviewerModel;
  const reviewerFamily = text
    .match(REVIEWER_FAMILY_RE)?.[1]
    ?.trim()
    .toLowerCase();
  if (reviewerFamily && KNOWN_REVIEWER_FAMILIES.has(reviewerFamily)) {
    return `vercel-ai-gateway/${reviewerFamily}`;
  }
  const unavailable = text.match(CAPY_UNAVAILABLE_MODEL_RE);
  if (unavailable?.[1]) {
    const slug = capyUnavailableModelSlug(unavailable[1]);
    if (slug) return slug;
  }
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
  return CAPY_SUMMARY_FINDINGS_RE.test(stripCapyReviewBadge(body));
}

/** @param {string} body */
export function capyReviewHasNoFindings(body = '') {
  const text = stripCapyReviewBadge(body);
  if (!text || capyReviewHasFindings(text)) return false;
  return CAPY_NO_ISSUES_RE.test(text);
}

/**
 * Unresolved Capy finding threads (`<!-- capy:finding:… -->`). Original commit
 * may predate the enrollee head when GitHub re-pins; unresolved findings still hold.
 * @param {Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string, body?: string }> | undefined} threads
 */
export function capyUnresolvedFindingThreads(threads) {
  for (const thread of threads ?? []) {
    if (thread?.isResolved || thread?.isOutdated) continue;
    if (!isCapyReviewerLogin(thread.authorLogin ?? '')) continue;
    if (!CAPY_FINDING_MARKER_RE.test(String(thread.body ?? ''))) continue;
    return true;
  }
  return false;
}

/** @deprecated Use {@link capyUnresolvedFindingThreads}; name kept for callers. */
export function capyUnresolvedThreadsOnHead(threads, _headSha) {
  return capyUnresolvedFindingThreads(threads);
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

function latestCapyReviewAtOnHead(reviews, headSha) {
  const head = String(headSha ?? '').toLowerCase();
  let latest = 0;
  for (const review of reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    if (String(review.commit_id ?? '').toLowerCase() !== head) continue;
    const at = Date.parse(String(review.submitted_at ?? '')) || 0;
    if (at > latest) latest = at;
  }
  return latest;
}

/** @param {Array<{ isResolved?: boolean, isOutdated?: boolean, comments?: { nodes?: Array<{ author?: { login?: string }, body?: string, originalCommit?: { oid?: string } }> } }> | null | undefined} nodes */
export function mapGraphqlReviewThreads(nodes) {
  return (nodes ?? []).map(thread => {
    const comment = thread?.comments?.nodes?.[0];
    return {
      isResolved: Boolean(thread?.isResolved),
      isOutdated: Boolean(thread?.isOutdated),
      commitOid: String(comment?.originalCommit?.oid ?? ''),
      authorLogin: String(comment?.author?.login ?? ''),
      body: String(comment?.body ?? ''),
    };
  });
}

/**
 * @param {{
 *   headSha: string,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
 *   prBody?: string,
 *   pr?: { body?: string },
 * }} input
 */
export function crossFamilyReviewInFlight(input) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  const body = String(input.prBody ?? '');
  if (/^\s*Review-pending:/im.test(body)) return false;

  let capyTriggerAt = 0;
  for (const comment of input.comments ?? []) {
    const text = String(comment?.body ?? '');
    const triggerAtCandidate = Date.parse(String(comment.createdAt ?? '')) || 0;
    if (CAPY_TRIGGER_RE.test(text) && triggerAtCandidate >= capyTriggerAt) {
      capyTriggerAt = triggerAtCandidate;
    }
  }
  if (
    capyTriggerAt &&
    latestCapyReviewAtOnHead(input.reviews, headSha) < capyTriggerAt
  ) {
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

/**
 * Exact-head clean reviews often omit Reviewer-model; Capy may record provider
 * only in a follow-up issue comment on the same PR.
 * @param {string} reviewBody
 * @param {{ comments?: Array<{ body?: string, authorLogin?: string }>, reviews?: Array<{ user?: { login?: string }, body?: string }> }} input
 */
function resolveCapyReviewModel(reviewBody, input) {
  const model = parseCapyReviewModel(reviewBody);
  if (model) return model;
  if (!capyReviewHasNoFindings(reviewBody)) return '';
  for (const body of capyBodies(input)) {
    const candidate = parseCapyReviewModel(body);
    if (candidate) return candidate;
  }
  return '';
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

function latestCapyExactHeadReview(reviews, headSha) {
  /** @type {null | { state?: string, submitted_at?: string, body?: string }} */
  let latest = null;
  for (const review of reviews ?? []) {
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
  return latest;
}

function evaluateCapyExactHeadReview(input, writerFamily) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  const latest = latestCapyExactHeadReview(input.reviews, headSha);
  if (!latest) return null;
  const state = String(latest.state ?? '').toUpperCase();
  if (
    capyReviewHasFindings(latest.body ?? '') ||
    (state === 'COMMENTED' && !capyReviewHasNoFindings(latest.body ?? ''))
  ) {
    return { allowed: false, reason: 'capy-review-has-findings' };
  }
  const named = parseCapyReviewModel(latest.body);
  const model = named || resolveCapyReviewModel(latest.body ?? '', input);
  const verdict = capyModelAdmission(model, writerFamily);
  let everyday = false;
  if (named ? verdict.ok : capyReviewHasNoFindings(latest.body)) {
    const inline = Array.isArray(input.inlineComments)
      ? input.inlineComments
      : [];
    const bodies = named
      ? readNamedCapyReviewBodies(
          latest.body,
          input.inlineComments,
          headSha,
          isCapyReviewerLogin
        )
      : capyBodies(input).concat(
          inline
            .filter(comment => isCapyReviewerLogin(comment?.user?.login))
            .map(comment => comment.body)
        );
    if (!bodies)
      return { allowed: false, reason: 'capy-inline-evidence-unreadable' };
    const models = bodies.flatMap(body =>
      readCapyModelDeclarations(
        stripCapyReviewBadge(body),
        KNOWN_REVIEWER_FAMILIES
      )
    );
    for (const declared of models) {
      const hold = capyModelAdmission(declared, writerFamily);
      if (!hold.ok) return { allowed: false, reason: hold.reason };
    }
    everyday =
      !named &&
      verdict.reason === 'capy-review-model-missing' &&
      !CAPY_FINDING_MARKER_RE.test(latest.body ?? '') &&
      models.length === 0 &&
      hasCompleteEverydayReviewEvidence(input, headSha);
  }
  if (!verdict.ok && !everyday)
    return { allowed: false, reason: verdict.reason };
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
  if (everyday) return { allowed: true, reason: 'capy-clean-review-everyday' };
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
 *   reviewThreads?: Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string, body?: string }>,
 *   changedFiles?: { baseSha: string, headSha: string, count: number, files: object[] } | null,
 *   inlineComments?: Array<{ body?: string, user?: { login?: string }, original_commit_id?: string }> | null,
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
  const writerFamily = resolveWriterFamily({
    body: pr.body,
    commitMessage: input.commitMessage,
  }).family;
  const exactHeadVerdict = evaluateCapyExactHeadReview(input, writerFamily);
  if (exactHeadVerdict && !exactHeadVerdict.allowed) {
    return { ...exactHeadVerdict, gate: undefined };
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
    if (exactHeadVerdict?.allowed) return { ...exactHeadVerdict, gate };
  }
  return { allowed: false, reason: gate.reason, gate };
}

export async function evaluateCrossFamilyLaneAdmissionWithEvidence(
  input,
  pullPath,
  readJson
) {
  const head = String(input.headSha ?? '').toLowerCase();
  const latest = latestCapyExactHeadReview(input.reviews, head);
  if (parseCapyReviewModel(latest?.body)) {
    const initial = evaluateCrossFamilyLaneAdmission({
      ...input,
      inlineComments: [],
    });
    if (!initial.allowed || initial.reason === 'non-agent-pr') return initial;
    const inlineComments = await readCrossFamilyInlineComments(
      pullPath,
      readJson
    ).catch(() => null);
    return evaluateCrossFamilyLaneAdmission({ ...input, inlineComments });
  }
  const initial = evaluateCrossFamilyLaneAdmission(input);
  if (
    initial.reason !== 'capy-review-model-missing' ||
    ('gate' in initial && initial.gate)
  )
    return initial;
  const evidence = await readEverydayReviewEvidence(pullPath, head, readJson);
  return evidence
    ? evaluateCrossFamilyLaneAdmission({ ...input, ...evidence })
    : initial;
}
