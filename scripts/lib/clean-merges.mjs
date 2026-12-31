/**
 * Verified clean merges per hour.
 *
 * A merged PR is clean only when:
 * 1. A post-merge review of its merge commit, by a model family other than
 *    the builder's, finds no real issue.
 * 2. It is not reverted, and no fix-forward PR references it within 72 hours.
 *
 * The fix-forward window must close before a merge is clean: younger than 72h
 * merges with a qualifying APPROVE stay pending until `maturesAt`.
 *
 * Unreviewed merges stay unverified after maturity. They never count as clean.
 * Builds on review-escapes linkage, JOV-18433 builder metadata, Capy review
 * receipts, and the existing Neon retrospective merge-commit comments.
 */
import { modelFamily, parseAgentPrMetadata } from './agent-pr-review.mjs';
import {
  FIX_FORWARD_WINDOW_HOURS,
  findFixForwards,
} from './clean-merges-fix-forward.mjs';

export {
  classifyFixForwardRepairStrength,
  findFixForwards,
} from './clean-merges-fix-forward.mjs';
export const SCHEMA = 'jovie-clean-merges/v1';
export { FIX_FORWARD_WINDOW_HOURS };
/** Sliding window aligned with `buildReport` 7d rollups. */
export const REPORT_WINDOW_HOURS = 168;
/**
 * Window `cleanRate` stays null when reviewed/matured is below this (sample
 * reviews on a few merges must not pass as a fleet rate).
 */
export const MIN_REVIEW_COVERAGE_FOR_CLEAN_RATE = 0.05;
/** Minimum qualifying post-merge reviews before publishing window `cleanRate`. */
export const MIN_REVIEWED_FOR_CLEAN_RATE = 25;

/**
 * @param {{ reviewed: number, matured: number }} input
 * @returns {{ publish: boolean, reason: string | null }}
 */
export function cleanRatePublishable({ reviewed, matured }) {
  if (reviewed === 0) {
    return { publish: false, reason: 'no-post-merge-reviews' };
  }
  if (matured === 0) {
    return { publish: false, reason: 'no-matured-merges' };
  }
  const coverage = reviewed / matured;
  if (matured <= MIN_REVIEWED_FOR_CLEAN_RATE) {
    return reviewed === matured
      ? { publish: true, reason: null }
      : { publish: false, reason: 'review-coverage-too-low' };
  }
  if (
    reviewed < MIN_REVIEWED_FOR_CLEAN_RATE ||
    coverage < MIN_REVIEW_COVERAGE_FOR_CLEAN_RATE
  ) {
    return { publish: false, reason: 'review-coverage-too-low' };
  }
  return { publish: true, reason: null };
}

/** Families that count as an independent post-merge reviewer (not builder / unknown). */
export const QUALIFYING_REVIEWER_FAMILIES = new Set([
  'anthropic',
  'openai',
  'google',
  'zai',
  'moonshotai',
]);
export const PR_SUBJECT = /\(#(\d+)\)\s*$/u;

const REVIEW_MARKERS = [
  /Reviewed commit:\s*squash\s+`?([0-9a-f]{7,40})`?/i,
  /Reviewed commit:\s*`?([0-9a-f]{7,40})`?/i,
  /cross-family-review\/v1\s+(\{[\s\S]*?\})/i,
  /Reviewer-family:\s*`?([a-z0-9-]+)`?/i,
  /Verdict:\s*`?(APPROVE(?:-WITH-FOLLOWUPS)?|REQUEST_CHANGES|needs-changes)`?/i,
];

/**
 * @param {string} subject
 * @returns {number | null}
 */
export function prNumberFromSubject(subject) {
  const match = PR_SUBJECT.exec(String(subject ?? ''));
  return match ? Number(match[1]) : null;
}

/**
 * @param {string} sha
 * @param {string} prefix
 */
export function shaMatches(sha, prefix) {
  const a = String(sha ?? '').toLowerCase();
  const b = String(prefix ?? '').toLowerCase();
  if (!a || !b) return false;
  return a.startsWith(b) || b.startsWith(a);
}

/**
 * @param {string} body
 */
export function parseBuilderFamily(body = '') {
  const meta = parseAgentPrMetadata(body);
  return meta.builderFamily || modelFamily(meta.builderModel) || '';
}

/**
 * Parse a post-merge review comment. Qualifying reviews name a merge commit
 * or an exact head, a reviewer family, and a verdict.
 * @param {{ body?: string, createdAt?: string, user?: string }} comment
 * @param {{ mergeSha?: string, mergedAt?: string }} pr
 */
export function parsePostMergeReview(comment, pr = {}) {
  const body = String(comment.body ?? '');
  const createdAt = comment.createdAt ?? '';
  if (pr.mergedAt && createdAt && createdAt < pr.mergedAt) return null;

  const receipt = body.match(/cross-family-review\/v1\s+(\{[\s\S]*?\})/i);
  let receiptJson = null;
  if (receipt) {
    try {
      receiptJson = JSON.parse(receipt[1]);
    } catch {
      receiptJson = null;
    }
  }

  const reviewed =
    body.match(
      /Reviewed commit:\*{0,2}\s*squash\s+`?([0-9a-f]{7,40})`?/i
    )?.[1] ||
    body.match(/Reviewed commit:\*{0,2}\s*`?([0-9a-f]{7,40})`?/i)?.[1] ||
    receiptJson?.head ||
    '';
  const reviewerFamily =
    body.match(/Reviewer-family:\s*`?([a-z0-9-]+)`?/i)?.[1] ||
    receiptJson?.family ||
    (/gemini neon|reviewer-family:\s*`?google/i.test(body) ? 'google' : '') ||
    (/capy-ai\[bot\]/i.test(comment.user ?? '') ? 'openai' : '');
  const reviewerModel =
    body.match(/Reviewer-model:\s*`?([^\s*`]+)`?/i)?.[1] ||
    receiptJson?.reviewer_model ||
    '';
  const verdictRaw =
    body.match(
      /Verdict:\*{0,2}\s*`?(APPROVE(?:-WITH-FOLLOWUPS)?|REQUEST_CHANGES|needs-changes)`?/i
    )?.[1] ||
    receiptJson?.verdict ||
    '';
  if (!verdictRaw && !reviewed) return null;

  const family =
    modelFamily(reviewerModel) || String(reviewerFamily).toLowerCase();
  const reviewedMerge = pr.mergeSha
    ? shaMatches(pr.mergeSha, reviewed)
    : Boolean(reviewed);
  return {
    reviewed,
    reviewedMerge,
    reviewerFamily: family,
    reviewerModel,
    verdict: String(verdictRaw).toUpperCase(),
    createdAt,
    user: comment.user ?? '',
    realIssue:
      /REQUEST_CHANGES|NEEDS-CHANGES|APPROVE-WITH-FOLLOWUPS/i.test(
        verdictRaw
      ) || /\bP0\b|\bP1\b/.test(body),
  };
}

/**
 * @param {ReturnType<typeof parsePostMergeReview>} review
 * @param {string} builderFamily
 */
export function isQualifyingReview(review, builderFamily = '') {
  if (!review?.reviewedMerge) return false;
  if (!review.reviewerFamily) return false;
  if (!QUALIFYING_REVIEWER_FAMILIES.has(review.reviewerFamily)) return false;
  if (builderFamily && review.reviewerFamily === builderFamily) return false;
  return true;
}

/**
 * @param {string} mergedAt ISO timestamp
 */
export function maturityAtMs(mergedAt) {
  const mergedMs = Date.parse(mergedAt);
  return mergedMs + FIX_FORWARD_WINDOW_HOURS * 3600 * 1000;
}

/**
 * @param {string} mergedAt
 * @param {number} [nowMs]
 */
export function isMergeMature(mergedAt, nowMs = Date.now()) {
  return nowMs >= maturityAtMs(mergedAt);
}

/**
 * @param {{
 *   pr: number,
 *   mergeSha: string,
 *   mergedAt: string,
 *   builderFamily?: string,
 *   reviews?: Array<ReturnType<typeof parsePostMergeReview>>,
 *   fixForwards?: Array<{ originPr: number, strength?: 'confirmed' | 'possible' }>,
 *   reverted?: boolean,
 *   nowMs?: number,
 *   commentsFetchFailed?: boolean,
 *   fixForwardEvidenceUnavailable?: boolean,
 * }} input
 */
export function classifyMerge(input) {
  const nowMs = input.nowMs ?? Date.now();
  const maturesAt = new Date(maturityAtMs(input.mergedAt)).toISOString();
  const mature = isMergeMature(input.mergedAt, nowMs);

  const reviews = (input.reviews ?? []).filter(Boolean);
  const qualifying = reviews.filter(review =>
    isQualifyingReview(review, input.builderFamily ?? '')
  );
  const issueReview = qualifying.find(review => review.realIssue);
  const cleanReview = qualifying.find(
    review => !review.realIssue && review.verdict === 'APPROVE'
  );
  const confirmedForward = (input.fixForwards ?? []).some(
    row => row.originPr === input.pr && row.strength === 'confirmed'
  );
  const possibleForward = (input.fixForwards ?? []).some(
    row => row.originPr === input.pr && row.strength === 'possible'
  );
  const hasQualifyingReview = qualifying.length > 0;
  if (input.reverted || confirmedForward || issueReview) {
    return {
      pr: input.pr,
      verdict: 'unclean',
      reason: input.reverted
        ? 'reverted'
        : confirmedForward
          ? 'fix-forward'
          : 'review-found-issue',
      maturesAt,
      mature,
      hasQualifyingReview,
      possibleFixForward: possibleForward,
      review: issueReview ?? cleanReview ?? qualifying[0] ?? null,
    };
  }
  if (!cleanReview) {
    if (!mature) {
      return {
        pr: input.pr,
        verdict: 'pending',
        reason: reviews.length
          ? 'awaiting-maturity-or-qualifying-review'
          : 'awaiting-maturity-and-review',
        maturesAt,
        mature,
        hasQualifyingReview,
        possibleFixForward: possibleForward,
        review: null,
      };
    }
    if (input.commentsFetchFailed || input.fixForwardEvidenceUnavailable) {
      return {
        pr: input.pr,
        verdict: 'unverified',
        reason: input.fixForwardEvidenceUnavailable
          ? 'fix-forward-evidence-unavailable'
          : 'comments-fetch-failed',
        maturesAt,
        mature,
        hasQualifyingReview,
        possibleFixForward: possibleForward,
        review: null,
      };
    }
    return {
      pr: input.pr,
      verdict: 'unverified',
      reason: reviews.length
        ? 'no-qualifying-post-merge-review'
        : 'missing-post-merge-review',
      maturesAt,
      mature,
      hasQualifyingReview,
      possibleFixForward: possibleForward,
      review: null,
    };
  }
  if (!mature) {
    return {
      pr: input.pr,
      verdict: 'pending',
      reason: 'awaiting-fix-forward-window',
      maturesAt,
      mature,
      hasQualifyingReview,
      possibleFixForward: possibleForward,
      review: cleanReview,
    };
  }
  if (input.fixForwardEvidenceUnavailable) {
    return {
      pr: input.pr,
      verdict: 'unverified',
      reason: 'fix-forward-evidence-unavailable',
      maturesAt,
      mature,
      hasQualifyingReview,
      possibleFixForward: possibleForward,
      review: cleanReview,
    };
  }
  return {
    pr: input.pr,
    verdict: 'clean',
    reason: 'qualifying-approve-matured',
    maturesAt,
    mature,
    hasQualifyingReview,
    possibleFixForward: possibleForward,
    review: cleanReview,
  };
}

/**
 * @param {Array<{ verdict: string, reason?: string, hasQualifyingReview?: boolean, possibleFixForward?: boolean, ts?: number, mergedAt?: string, mature?: boolean }>} rows
 * @param {number} hours
 * @param {number} [nowMs]
 */
export function summarizeWindow(rows, hours, nowMs = Date.now()) {
  const merges = rows.length;
  const pending = rows.filter(row => row.verdict === 'pending').length;
  const matured = rows.filter(
    row =>
      row.mature === true ||
      (row.mergedAt && isMergeMature(row.mergedAt, nowMs)) ||
      (row.ts &&
        nowMs - row.ts * 1000 >= FIX_FORWARD_WINDOW_HOURS * 3600 * 1000)
  ).length;
  const clean = rows.filter(row => row.verdict === 'clean').length;
  const unclean = rows.filter(row => row.verdict === 'unclean').length;
  const possibleNotClean = rows.filter(row => row.possibleFixForward).length;
  const commentsUnavailable = rows.filter(
    row =>
      row.verdict === 'unverified' && row.reason === 'comments-fetch-failed'
  ).length;
  const withoutPostMergeReview = rows.filter(
    row =>
      row.verdict === 'unverified' &&
      (row.reason === 'missing-post-merge-review' ||
        row.reason === 'no-qualifying-post-merge-review')
  ).length;
  const reviewed = rows.filter(row => row.hasQualifyingReview === true).length;
  const unreviewed = withoutPostMergeReview;
  const unverified = unreviewed + commentsUnavailable;
  const knownNotClean = unclean;
  const rateGate = cleanRatePublishable({ reviewed, matured });
  const ratesKnown = rateGate.publish;
  return {
    hours,
    merges,
    pending,
    matured,
    reviewed,
    reviewCoverage:
      matured === 0 ? null : Number((reviewed / matured).toFixed(4)),
    clean,
    knownNotClean,
    possibleNotClean,
    unclean: knownNotClean,
    unreviewed,
    withoutPostMergeReview,
    commentsUnavailable,
    unverified,
    mergesPerHour: hours === 0 ? null : Number((merges / hours).toFixed(3)),
    cleanMergesPerHour: ratesKnown ? Number((clean / hours).toFixed(3)) : null,
    cleanRate: ratesKnown ? Number((clean / reviewed).toFixed(4)) : null,
    cleanRateReason: ratesKnown ? null : rateGate.reason,
    cleanRateAmongMatured: ratesKnown
      ? Number((clean / matured).toFixed(4))
      : null,
  };
}

/**
 * @param {{
 *   merges: Array<{ pr: number, ts: number, sha: string, subject: string, mergeBody?: string, body?: string, prBody?: string, prBodyFetchStatus?: string, mergedAt: string, builderFamily?: string, comments?: object[], commentsFetchStatus?: string }>,
 *   nowMs: number,
 * }} input
 */
export function buildReport({ merges, nowMs }) {
  const { links: fixForwardLinks, evidenceUnavailable } = findFixForwards(
    merges,
    { evidenceMode: 'pr-body' }
  );
  const originsWithConfirmedForward = new Set(
    fixForwardLinks
      .filter(row => row.strength === 'confirmed')
      .map(row => row.originPr)
  );
  const originsWithPossibleForward = new Set(
    fixForwardLinks
      .filter(row => row.strength === 'possible')
      .map(row => row.originPr)
  );
  const originsWithUnavailableEvidence = new Set(
    evidenceUnavailable
      .filter(
        row =>
          !originsWithConfirmedForward.has(row.originPr) &&
          !originsWithPossibleForward.has(row.originPr)
      )
      .map(row => row.originPr)
  );
  const classified = merges.map(row => {
    const reviews = (row.comments ?? [])
      .map(comment =>
        parsePostMergeReview(comment, {
          mergeSha: row.sha,
          mergedAt: row.mergedAt,
        })
      )
      .filter(Boolean);
    const mergeHay = `${row.subject}\n${row.mergeBody ?? row.body ?? ''}`;
    return {
      ...row,
      ...classifyMerge({
        pr: row.pr,
        mergeSha: row.sha,
        mergedAt: row.mergedAt,
        builderFamily:
          row.builderFamily ??
          parseBuilderFamily(
            `${mergeHay}\n${row.prBodyFetchStatus === 'ok' ? row.prBody : ''}`
          ),
        reviews,
        fixForwards: fixForwardLinks,
        fixForwardEvidenceUnavailable: originsWithUnavailableEvidence.has(
          row.pr
        ),
        reverted: merges.some(
          later =>
            later.ts > row.ts &&
            /^revert\b/iu.test(later.subject) &&
            new RegExp(`#${row.pr}\\b`).test(
              `${later.subject}\n${later.mergeBody ?? later.body ?? ''}`
            )
        ),
        nowMs,
        commentsFetchFailed: row.commentsFetchStatus === 'failed',
      }),
    };
  });
  const inWindow = hours =>
    classified.filter(row => nowMs - row.ts * 1000 <= hours * 3600 * 1000);
  return {
    schema: SCHEMA,
    generatedAt: new Date(nowMs).toISOString(),
    windowHours: { h24: 24, d7: 168 },
    fixForwardWindowHours: FIX_FORWARD_WINDOW_HOURS,
    cleanRatePolicy: {
      minReviewCoverageForCleanRate: MIN_REVIEW_COVERAGE_FOR_CLEAN_RATE,
      minReviewedForCleanRate: MIN_REVIEWED_FOR_CLEAN_RATE,
    },
    h24: summarizeWindow(inWindow(24), 24, nowMs),
    d7: summarizeWindow(inWindow(168), 168, nowMs),
    verdicts: classified
      .filter(row => nowMs - row.ts * 1000 <= 168 * 3600 * 1000)
      .map(row => ({
        pr: row.pr,
        sha: row.sha,
        mergedAt: row.mergedAt,
        verdict: row.verdict,
        reason: row.reason,
        maturesAt: row.maturesAt,
        mature: row.mature,
        hasQualifyingReview: row.hasQualifyingReview ?? false,
        possibleFixForward: row.possibleFixForward ?? false,
      })),
  };
}

export { REVIEW_MARKERS };
