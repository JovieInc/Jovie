/**
 * Fail-closed cross-family review attestation (JOV-18433 / JOV-18479).
 * Reviews come from GitHub comments and formal reviews only — never PR body prose.
 */
import {
  isAgentPullRequest,
  modelFamily,
  parseAgentPrMetadata,
} from './agent-pr-review.mjs';

export const SCHEMA = 'cross-family-review/v1';
export const CHECK_NAME = 'Cross-Family Review Gate';
export const METRIC_LOG_PREFIX = 'cross-family-review-gate-metric/v1';

export const ATTESTATION_RE =
  /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/gi;

/** Bots that may post a cross-family APPROVE attestation (login without [bot]). */
export const CROSS_FAMILY_REVIEWER_LOGINS = Object.freeze([
  'gemini-code-assist',
  'chatgpt-codex-connector',
  'copilot-pull-request-reviewer',
  'greptile-apps',
  'cursor',
]);

const BUILDER_FAMILY_TRAILER = /^Builder-family:\s*(.+)\s*$/im;
const BUILDER_MODEL_TRAILER = /^Builder-model:\s*(.+)\s*$/im;
const SHA40 = /^[0-9a-f]{40}$/;

/** @param {string} login */
export function normalizeReviewerLogin(login) {
  return String(login ?? '')
    .trim()
    .toLowerCase()
    .replace(/\[bot\]$/, '');
}

/** @param {string} login */
export function isAllowlistedCrossFamilyReviewer(login) {
  return CROSS_FAMILY_REVIEWER_LOGINS.includes(normalizeReviewerLogin(login));
}

/**
 * @param {Array<{ body?: string, authorLogin?: string, submittedAt?: string, createdAt?: string }>} entries
 * @returns {Array<{ raw: object, authorLogin?: string, submittedAt?: string }>}
 */
export function extractAttestationsFromBodies(entries) {
  const out = [];
  for (const entry of entries ?? []) {
    const body = String(entry?.body ?? '');
    if (!body) continue;
    let match;
    ATTESTATION_RE.lastIndex = 0;
    while ((match = ATTESTATION_RE.exec(body)) !== null) {
      try {
        const raw = JSON.parse(match[1]);
        out.push({
          raw,
          authorLogin: entry.authorLogin ?? '',
          submittedAt: entry.submittedAt ?? entry.createdAt ?? '',
        });
      } catch {
        /* ignore malformed */
      }
    }
  }
  return out;
}

/**
 * @param {{ body?: string, commitMessage?: string }} input
 */
export function resolveWriterFamily(input = {}) {
  const msg = String(input.commitMessage ?? '');
  const trailerFamily = msg.match(BUILDER_FAMILY_TRAILER)?.[1]?.trim();
  const trailerModel = msg.match(BUILDER_MODEL_TRAILER)?.[1]?.trim();
  if (trailerFamily) {
    return {
      family: modelFamily(trailerFamily) || trailerFamily.toLowerCase(),
      model: trailerModel ?? '',
      source: 'commit-trailer',
    };
  }
  if (trailerModel) {
    return {
      family: modelFamily(trailerModel),
      model: trailerModel,
      source: 'commit-trailer',
    };
  }
  const meta = parseAgentPrMetadata(input.body ?? '');
  if (meta.builderFamily) {
    return {
      family: meta.builderFamily.toLowerCase(),
      model: meta.builderModel ?? '',
      source: 'pr-metadata',
    };
  }
  if (meta.builderModel) {
    return {
      family: modelFamily(meta.builderModel),
      model: meta.builderModel,
      source: 'pr-metadata',
    };
  }
  return { family: '', model: '', source: 'missing' };
}

/**
 * @param {object} raw
 * @param {string} headSha
 */
export function validateAttestationPayload(raw, headSha) {
  if (!raw || typeof raw !== 'object')
    return { ok: false, reason: 'not-object' };
  const verdict = String(raw.verdict ?? '').toUpperCase();
  if (verdict !== 'APPROVE')
    return { ok: false, reason: 'verdict-not-approve' };
  const attestedHead = String(raw.headSha ?? '').toLowerCase();
  if (!SHA40.test(attestedHead) || attestedHead !== headSha.toLowerCase()) {
    return { ok: false, reason: 'head-sha-mismatch' };
  }
  const reviewerFamily = String(
    raw.reviewerFamily ?? modelFamily(String(raw.reviewerModel ?? ''))
  ).toLowerCase();
  const writerFamily = String(raw.writerFamily ?? '').toLowerCase();
  if (!reviewerFamily) return { ok: false, reason: 'missing-reviewer-family' };
  if (!writerFamily) return { ok: false, reason: 'missing-writer-family' };
  if (reviewerFamily === writerFamily) {
    return { ok: false, reason: 'same-family' };
  }
  return {
    ok: true,
    reviewerFamily,
    writerFamily,
    reviewerModel: String(raw.reviewerModel ?? ''),
    reviewedAt: String(raw.reviewedAt ?? ''),
  };
}

/**
 * @param {Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string } }>} reviews
 * @param {string} headSha
 */
export function latestChangesRequestedOnHead(reviews, headSha) {
  const head = headSha.toLowerCase();
  const relevant = (reviews ?? [])
    .filter(
      r =>
        String(r.state ?? '').toUpperCase() === 'CHANGES_REQUESTED' &&
        String(r.commit_id ?? '').toLowerCase() === head
    )
    .sort(
      (a, b) =>
        Date.parse(a.submitted_at ?? '') - Date.parse(b.submitted_at ?? '')
    );
  return relevant.at(-1) ?? null;
}

/**
 * @param {{
 *   pr: { headRefName?: string, body?: string, authorLogin?: string, number?: number },
 *   headSha: string,
 *   commitMessage?: string,
 *   commentBodies?: Array<{ body?: string, authorLogin?: string, createdAt?: string }>,
 *   reviews?: Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>,
 *   allowReviewerLogins?: readonly string[],
 * }} input
 */
export function evaluateCrossFamilyReviewGate(input) {
  const pr = input.pr ?? {};
  const headSha = String(input.headSha ?? '').toLowerCase();
  const allow = new Set(
    (input.allowReviewerLogins ?? CROSS_FAMILY_REVIEWER_LOGINS).map(
      normalizeReviewerLogin
    )
  );

  if (!SHA40.test(headSha)) {
    return {
      ok: false,
      mode: 'invalid-head',
      reason: 'missing-or-invalid-head-sha',
    };
  }

  if (!isAgentPullRequest(pr)) {
    return { ok: true, mode: 'non-agent-pr', reason: 'not-an-agent-pr' };
  }

  const writer = resolveWriterFamily({
    body: pr.body,
    commitMessage: input.commitMessage,
  });
  if (!writer.family) {
    return {
      ok: false,
      mode: 'missing-writer-family',
      reason: 'agent-pr-missing-builder-family',
      writer,
    };
  }

  const reviewBodies = (input.reviews ?? []).map(r => ({
    body: r.body ?? '',
    authorLogin: r.user?.login ?? '',
    submittedAt: r.submitted_at ?? '',
  }));
  const attestations = extractAttestationsFromBodies([
    ...(input.commentBodies ?? []),
    ...reviewBodies,
  ]);

  /** @type {Array<{ authorLogin: string, submittedAt: string, validation: ReturnType<typeof validateAttestationPayload> }>} */
  const valid = [];
  for (const att of attestations) {
    if (!allow.has(normalizeReviewerLogin(att.authorLogin))) continue;
    const validation = validateAttestationPayload(att.raw, headSha);
    if (!validation.ok) continue;
    if (validation.writerFamily !== writer.family) continue;
    if (validation.reviewerFamily === writer.family) continue;
    valid.push({
      authorLogin: att.authorLogin,
      submittedAt:
        att.submittedAt || validation.reviewedAt || att.raw.reviewedAt || '',
      validation,
    });
  }

  valid.sort(
    (a, b) =>
      (Date.parse(a.submittedAt || '') || 0) -
      (Date.parse(b.submittedAt || '') || 0)
  );
  const latestApproval = valid.at(-1);
  if (!latestApproval) {
    return {
      ok: false,
      mode: 'missing-attestation',
      reason: 'no-valid-cross-family-attestation',
      writer,
    };
  }

  const changeRequest = latestChangesRequestedOnHead(input.reviews, headSha);
  if (changeRequest) {
    const crAt = Date.parse(changeRequest.submitted_at ?? '');
    const appAt = Date.parse(String(latestApproval.submittedAt ?? ''));
    if (!Number.isFinite(appAt) || crAt >= appAt) {
      return {
        ok: false,
        mode: 'changes-requested',
        reason: 'request-changes-newer-than-approval',
        writer,
        changeRequestBy: changeRequest.user?.login ?? '',
        approval: latestApproval,
      };
    }
  }

  return {
    ok: true,
    mode: 'approved',
    reason: 'cross-family-attestation',
    writer,
    approval: latestApproval,
  };
}

/**
 * Example block reviewers paste into a PR comment or review body.
 * @param {{ headSha: string, writerFamily: string, reviewerFamily: string, reviewerModel?: string, prNumber?: number, reviewedAt?: string }} input
 */
export function formatCrossFamilyAttestation({
  headSha,
  writerFamily,
  reviewerFamily,
  reviewerModel = '',
  prNumber,
  reviewedAt = new Date().toISOString(),
}) {
  const payload = JSON.stringify({
    verdict: 'APPROVE',
    headSha,
    writerFamily,
    reviewerFamily,
    ...(reviewerModel ? { reviewerModel } : {}),
    ...(prNumber != null ? { prNumber } : {}),
    reviewedAt,
  });
  return `<!-- cross-family-review/v1 ${payload} -->`;
}
