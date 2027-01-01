/**
 * Capy (builder_family, risk_tier) lane admission (JOV-18433 / JOV-18479 / JOV-18672).
 * Merge-queue enroll controllers call this module. It is not a GitHub required
 * check and does not replace PR Ready / Migration Guard / Fork PR Gate /
 * PR Size Guard / Company guards.
 *
 * Codex (chatgpt-codex-connector) is never an accepted reviewer or fallback.
 * Capy posts a COMMENTED review. A clean `Capy found no issues` body from
 * capy-ai on the exact head is provenance even when it names no model.
 * Named Grok / xAI reviewer models still fail closed.
 *
 * High findings block on auth-identity, billing-money, db-migrations,
 * security/middleware, merge-queue admission, and production-controller.
 * Grok-built PRs on other paths need one Capy review and the REVIEW_BAR
 * two-round cap; leftover non-High notes are advisory Linear follow-up.
 */
import {
  isAgentPullRequest,
  MAX_REVIEW_ROUNDS,
  parseAgentPrMetadata,
} from './agent-pr-review.mjs';
import {
  capyModelAdmission,
  capyReviewHasFindings,
  capyReviewHasNoFindings,
  capyReviewRoundCount,
  capyUnresolvedFindingAssessments,
  classifyCapyAdmissionRisk,
  isCapyReviewerLogin,
  isCapyTriggerAuthor,
  isCodexConnectorLogin,
  isGrokBuilder,
  latestCapyReviewAtOnHead,
  parseCapyFindingSeverity,
  parseCapyReviewModel,
} from './capy-admission-policy.mjs';
import {
  latestChangesRequestedOnHead,
  resolveWriterFamily,
} from './cross-family-review.mjs';

export {
  CAPY_HIGH_BLOCK_RULE_IDS,
  CAPY_REVIEWER_LOGIN,
  CODEX_CONNECTOR_LOGIN,
  capyModelAdmission,
  capyReviewHasFindings,
  capyReviewHasNoFindings,
  capyReviewRoundCount,
  capyUnresolvedFindingAssessments,
  capyUnresolvedFindingThreads,
  capyUnresolvedThreadsOnHead,
  classifyCapyAdmissionRisk,
  isCapyReviewerLogin,
  isCapyTriggerAuthor,
  isCodexConnectorLogin,
  isGrokBuilder,
  LANE_CROSS_FAMILY_REVIEWER_LOGINS,
  mapGraphqlChangedFiles,
  mapGraphqlReviewThreads,
  parseCapyFindingSeverity,
  parseCapyReviewModel,
  parseCapyThreadSeverity,
  parseCodexReviewState,
  stripCapyReviewBadge,
} from './capy-admission-policy.mjs';

const CAPY_TRIGGER_RE = /@capy\s+review\b/i;
const SHA40 = /^[0-9a-f]{40}$/i;

/**
 * @typedef {object} CrossFamilyLaneAdmission
 * @property {boolean} allowed
 * @property {string} reason
 * @property {boolean} [followUp]
 * @property {boolean} [linearFollowUp]
 * @property {string} [riskTier]
 * @property {string} [builderFamily]
 * @property {string} [reviewerModel]
 * @property {string} [reviewerFamily]
 * @property {number} [rounds]
 */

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
    if (!CAPY_TRIGGER_RE.test(text)) continue;
    if (!isCapyTriggerAuthor(comment?.authorLogin ?? '')) continue;
    const triggerAtCandidate = Date.parse(String(comment.createdAt ?? '')) || 0;
    if (triggerAtCandidate >= capyTriggerAt) {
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

function namedCapyModelHold(input, writerFamily) {
  const models = capyBodies(input).map(parseCapyReviewModel).filter(Boolean);
  for (const model of models) {
    const verdict = capyModelAdmission(model, writerFamily);
    if (!verdict.ok) return { allowed: false, reason: verdict.reason };
  }
  return null;
}

function highFindingHold({ highRisk, grok, rounds }) {
  if (highRisk) {
    return { allowed: false, reason: 'capy-review-has-high-findings' };
  }
  if (grok && rounds < MAX_REVIEW_ROUNDS) {
    return { allowed: false, reason: 'capy-review-has-high-findings' };
  }
  return null;
}

function advisoryFollowUp(reason, extra = {}) {
  return {
    allowed: true,
    reason,
    followUp: true,
    linearFollowUp: true,
    ...extra,
  };
}

function evaluateThreadHold(threads, policy) {
  const items = capyUnresolvedFindingAssessments(threads);
  const blocking = items.filter(item => item.severity !== 'medium');
  if (blocking.length === 0) return null;
  const hold = highFindingHold(policy);
  if (!hold) return null;
  return { ...hold, reason: 'capy-unresolved-review-thread' };
}

function evaluateCapyExactHeadReview(input, writerFamily, policy) {
  const headSha = String(input.headSha ?? '').toLowerCase();
  /** @type {null | { state?: string, submitted_at?: string, body?: string }} */
  let latest = null;
  for (const review of input.reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    if (isCodexConnectorLogin(review?.user?.login ?? '')) continue;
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
  const severity = parseCapyFindingSeverity(latest.body ?? '');
  const looksLikeFindings =
    capyReviewHasFindings(latest.body ?? '') ||
    (state === 'COMMENTED' && !capyReviewHasNoFindings(latest.body ?? ''));
  const highish =
    severity.high > 0 ||
    severity.unknown ||
    (looksLikeFindings && severity.medium === 0 && severity.high === 0);

  const model = parseCapyReviewModel(latest.body ?? '');
  const verdict = capyModelAdmission(model, writerFamily);
  if (!verdict.ok) return { allowed: false, reason: verdict.reason };

  if (highish) {
    const hold = highFindingHold(policy);
    if (hold) return hold;
    return advisoryFollowUp('capy-round-cap-advisory', {
      reviewerModel: verdict.model,
      reviewerFamily: verdict.family,
      rounds: policy.rounds,
    });
  }

  if (looksLikeFindings && severity.medium > 0) {
    return advisoryFollowUp('capy-medium-findings-advisory', {
      reviewerModel: verdict.model,
      reviewerFamily: verdict.family,
    });
  }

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
 *   files?: string[],
 *   filesTruncated?: boolean,
 *   comments?: Array<{ body?: string, authorLogin?: string, createdAt?: string, updatedAt?: string }>,
 *   reviews?: Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
 *   reviewThreads?: Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string, body?: string }>,
 * }} input
 * @returns {CrossFamilyLaneAdmission}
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

  const writerFamily = resolveWriterFamily({
    body: pr.body,
    commitMessage: input.commitMessage,
  }).family;
  const grok = isGrokBuilder(pr, input.commitMessage);
  const files = Array.isArray(input.files) ? input.files : [];
  const risk = classifyCapyAdmissionRisk(files);
  const highRisk = Boolean(input.filesTruncated) || risk.high;
  const meta = parseAgentPrMetadata(pr.body ?? '');
  const rounds = Math.max(
    Number(meta.reviewRound || 0) || 0,
    capyReviewRoundCount(input.reviews)
  );
  const policy = { highRisk, grok, rounds };

  const namedHold = namedCapyModelHold(input, writerFamily);
  if (namedHold) return namedHold;

  const threadHold = evaluateThreadHold(input.reviewThreads, policy);
  if (threadHold) {
    return { ...threadHold, riskTier: highRisk ? 'high' : 'medium' };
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

  const exactHeadVerdict = evaluateCapyExactHeadReview(
    input,
    writerFamily,
    policy
  );
  if (exactHeadVerdict) {
    return {
      ...exactHeadVerdict,
      riskTier: highRisk ? 'high' : 'medium',
      builderFamily: writerFamily,
    };
  }

  if (highRisk || grok) {
    return {
      allowed: false,
      reason: 'no-valid-cross-family-review',
      riskTier: highRisk ? 'high' : 'medium',
      builderFamily: writerFamily,
    };
  }

  return {
    allowed: true,
    reason: 'capy-advisory-non-high-risk',
    riskTier: 'medium',
    builderFamily: writerFamily,
  };
}
