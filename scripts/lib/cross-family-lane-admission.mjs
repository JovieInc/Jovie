import { isAgentPullRequest, modelFamily } from './agent-pr-review.mjs';
import {
  classifyCrossFamilyChanges,
  readCrossFamilyChangedFiles,
  readCrossFamilyInlineComments,
} from './cross-family-change-risk.mjs';
import {
  evaluateCrossFamilyReviewGate,
  latestChangesRequestedOnHead,
  normalizeReviewerLogin,
  resolveWriterFamily,
} from './cross-family-review.mjs';

const CODEX_STATE_RE = /<!--\s*codex-review-state:v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_TRIGGER_RE = /@capy\s+review\b/i;
const CAPY_ADVISORY_RE = /Advisory review by ([^,\r\n]+), a Capy agent/gi;
const REVIEWER_IDENTITY_RE =
  /^[ \t]*Reviewer-(model|provider|family):[ \t]*(\S[^\r\n]*)$/gim;
const CAPY_UNAVAILABLE_SUFFIX_RE =
  /\bmodel,[ \t]*exact[ \t]+ID[ \t]+unavailable\b/gi;
const CAPY_SKILL_PACK_RE =
  /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;
const ATTESTATION_RE =
  /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;
const CAPY_BADGE_RE =
  /<!--\s*capy-badge:start\s*-->[\s\S]*?<!--\s*capy-badge:end\s*-->/gi;
const CAPY_NO_ISSUES_RE = /\bCapy found no issues\b/i;
/** Summary counts potential issues; informational "left N note(s)" is not a finding. */
const CAPY_SUMMARY_FINDINGS_RE =
  /found \d+ potential issues?|needs a change|not approved yet|verdict:\s*not approved/i;
const CAPY_FINDING_MARKER_RE = /<!--\s*capy:finding:[^>]+\s*-->/i;
const SHA40 = /^[0-9a-f]{40}$/i;
const UNVERIFIABLE_CAPY_MODEL = 'unverifiable-model';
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

function capyProviderModel(provider) {
  const normalized = String(provider ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');
  if (normalized === 'grok') return 'xai/grok';
  const family =
    normalized === 'z.ai'
      ? 'zai'
      : normalized === 'moonshot'
        ? 'moonshotai'
        : normalized;
  return KNOWN_REVIEWER_FAMILIES.has(family)
    ? `vercel-ai-gateway/${family}`
    : UNVERIFIABLE_CAPY_MODEL;
}

/** @param {string} body */
function capyReviewModelDeclarations(body = '') {
  const text = stripCapyReviewBadge(body);
  const models = [];
  for (const [, model] of text.matchAll(CAPY_ADVISORY_RE)) {
    models.push(model.trim() || UNVERIFIABLE_CAPY_MODEL);
  }
  const prose = text.replace(REVIEWER_IDENTITY_RE, (_, field, identity) => {
    const [suffix] = identity.matchAll(CAPY_UNAVAILABLE_SUFFIX_RE);
    models.push(
      suffix
        ? capyProviderModel(identity.slice(0, suffix.index))
        : field.toLowerCase() === 'model'
          ? identity.trim()
          : capyProviderModel(identity)
    );
    return '';
  });
  for (const match of prose.matchAll(CAPY_UNAVAILABLE_SUFFIX_RE)) {
    const prefix = prose.slice(Math.max(0, match.index - 80), match.index);
    const provider = prefix
      .split(/[\r\n"“(]/)
      .at(-1)
      ?.trim()
      .replace(
        /^(?:(?:reviewed|generated|run) (?:by|with|using)|the review for this head records) (?:an? )?/i,
        ''
      );
    models.push(capyProviderModel(provider));
  }
  for (const { pattern, key } of [
    { pattern: CAPY_SKILL_PACK_RE, key: 'reviewer' },
    { pattern: ATTESTATION_RE, key: 'reviewerModel' },
  ]) {
    for (const [, receipt] of text.matchAll(pattern)) {
      try {
        const model = JSON.parse(receipt)?.[key];
        if (typeof model === 'string' && model.trim())
          models.push(model.trim());
        else if (model != null) models.push(UNVERIFIABLE_CAPY_MODEL);
      } catch {
        models.push(UNVERIFIABLE_CAPY_MODEL);
      }
    }
  }
  return models;
}

export function parseCapyReviewModel(body = '') {
  return capyReviewModelDeclarations(body)[0] ?? '';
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

/** @param {string} model @param {string} writerFamily */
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

/**
 * @param {Array<{ isResolved?: boolean, isOutdated?: boolean, comments?: { nodes?: Array<{ author?: { login?: string }, body?: string, originalCommit?: { oid?: string } }> } }> | null | undefined} nodes
 */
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
 * @param {Pick<Parameters<typeof evaluateCrossFamilyLaneAdmission>[0], 'headSha' | 'comments' | 'reviews' | 'pr'> & { prBody?: string }} input
 */
export function crossFamilyReviewInFlight(input) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  const body = String(input.prBody ?? '');
  if (/^\s*Review-pending:/im.test(body)) return false;

  let capyTriggerAt = 0;
  for (const comment of input.comments ?? []) {
    const text = String(comment?.body ?? '');
    const triggerAtCandidate = Date.parse(String(comment.createdAt ?? '')) || 0;
    if (CAPY_TRIGGER_RE.test(text))
      capyTriggerAt = Math.max(capyTriggerAt, triggerAtCandidate);
  }
  return Boolean(
    capyTriggerAt &&
      latestCapyReviewAtOnHead(input.reviews, headSha) < capyTriggerAt
  );
}

function isCurrentCapyCommit(commit, headSha) {
  const sha = String(commit ?? '').toLowerCase();
  return !SHA40.test(sha) || sha === headSha;
}

function capyBodies(input, headSha = '') {
  const bodies = [];
  let firstReviewAt = Infinity;
  for (const review of input.reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    if (headSha && !isCurrentCapyCommit(review.commit_id, headSha)) continue;
    if (headSha && String(review.commit_id).toLowerCase() === headSha)
      firstReviewAt = Math.min(
        firstReviewAt,
        Date.parse(review.submitted_at) || -Infinity
      );
    bodies.push(String(review.body ?? ''));
  }
  for (const comment of input.comments ?? []) {
    if (!isCapyReviewerLogin(comment?.authorLogin ?? '')) continue;
    const created = Date.parse(comment.createdAt);
    const updated = Date.parse(comment.updatedAt);
    const latest = Math.max(created || -Infinity, updated || -Infinity);
    if (headSha && latest !== -Infinity && latest < firstReviewAt) continue;
    bodies.push(String(comment.body ?? ''));
  }
  return bodies;
}

function capyApprovalHolds(input, writerFamily, scopedHead) {
  const models = capyBodies(input, scopedHead).flatMap(
    capyReviewModelDeclarations
  );
  if (models.length === 0)
    return { allowed: false, reason: 'capy-review-model-missing' };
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
  const currentModels = capyReviewModelDeclarations(latest.body ?? '');
  const scopedHead = currentModels.length ? headSha : '';
  const topLevelModels = capyBodies(input, scopedHead).flatMap(
    capyReviewModelDeclarations
  );
  const declaredModels = topLevelModels.concat(
    (input.inlineComments ?? [])
      .filter(
        comment =>
          isCapyReviewerLogin(comment?.user?.login ?? '') &&
          (!scopedHead ||
            isCurrentCapyCommit(comment.original_commit_id, scopedHead))
      )
      .flatMap(comment => capyReviewModelDeclarations(comment.body))
  );
  for (const declared of declaredModels) {
    const verdict = capyModelAdmission(declared, writerFamily);
    if (!verdict.ok) return { allowed: false, reason: verdict.reason };
  }
  const clean = capyReviewHasNoFindings(latest.body ?? '');
  const model = currentModels[0] || (clean ? (topLevelModels[0] ?? '') : '');
  const verdict = capyModelAdmission(model, writerFamily);
  const everyday =
    verdict.reason === 'capy-review-model-missing' &&
    clean &&
    !CAPY_FINDING_MARKER_RE.test(latest.body ?? '') &&
    Array.isArray(input.reviewThreads) &&
    input.reviewThreads.length < 100 &&
    Array.isArray(input.inlineComments) &&
    declaredModels.length === 0 &&
    input.inlineComments.every(
      comment =>
        typeof comment?.body === 'string' &&
        typeof comment?.user?.login === 'string'
    ) &&
    !classifyCrossFamilyChanges(input.changedFiles, headSha).sensitive;
  if (!verdict.ok && !everyday)
    return { allowed: false, reason: verdict.reason };
  const changeRequest = latestChangesRequestedOnHead(input.reviews, headSha);
  if (changeRequest) {
    const crAt = Date.parse(changeRequest.submitted_at ?? '');
    const appAt = Date.parse(String(latest.submitted_at ?? ''));
    if (!Number.isFinite(appAt) || crAt >= appAt)
      return { allowed: false, reason: 'request-changes-newer-than-approval' };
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
  if (!isAgentPullRequest(pr)) return { allowed: true, reason: 'non-agent-pr' };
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
    const scopedHead = hasNamedCapyReview(input, headSha) ? headSha : '';
    const hold = capyApprovalHolds(input, writerFamily, scopedHead);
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

function hasNamedCapyReview(input, head) {
  return Boolean(
    parseCapyReviewModel(latestCapyExactHeadReview(input.reviews, head)?.body)
  );
}

export async function evaluateCrossFamilyLaneAdmissionWithEvidence(
  input,
  pullPath,
  readJson
) {
  const initial = evaluateCrossFamilyLaneAdmission(input);
  const head = String(input.headSha ?? '').toLowerCase();
  const unnamed = initial.reason === 'capy-review-model-missing';
  const named =
    initial.allowed &&
    initial.reason !== 'non-agent-pr' &&
    hasNamedCapyReview(input, head);
  if (!unnamed && !named) return initial;
  const unreadable = {
    allowed: false,
    reason: 'capy-inline-evidence-unreadable',
  };
  try {
    const changedFiles = unnamed
      ? await readCrossFamilyChangedFiles(pullPath, head, readJson)
      : input.changedFiles;
    if (unnamed && classifyCrossFamilyChanges(changedFiles, head).sensitive)
      return initial;
    const inlineComments = await readCrossFamilyInlineComments(
      pullPath,
      readJson
    );
    if (
      named &&
      !inlineComments?.every(
        comment =>
          typeof comment?.body === 'string' &&
          typeof comment?.user?.login === 'string' &&
          comment.user.login.trim()
      )
    )
      return unreadable;
    return evaluateCrossFamilyLaneAdmission({
      ...input,
      changedFiles,
      inlineComments,
    });
  } catch {
    return named ? unreadable : initial;
  }
}
