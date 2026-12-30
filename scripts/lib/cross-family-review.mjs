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

/**
 * GitHub logins that may post an attestation. Excludes shared identities (e.g.
 * cursor[bot]) that both writers and reviewers use — those cannot prove family.
 */
export const CROSS_FAMILY_REVIEWER_LOGINS = Object.freeze([
  'gemini-code-assist',
  'chatgpt-codex-connector',
  'copilot-pull-request-reviewer',
  'greptile-apps',
]);

/** Logins that must never attest (shared writer/reviewer surface). */
export const SHARED_REVIEWER_LOGINS = Object.freeze(['cursor']);

/**
 * Families we trust for a login when `reviewerModel` is absent (not self-declared JSON).
 * @type {Readonly<Record<string, string>>}
 */
export const TRUSTED_REVIEWER_LOGIN_FAMILY = Object.freeze({
  'gemini-code-assist': 'google',
  'chatgpt-codex-connector': 'openai',
  'copilot-pull-request-reviewer': 'openai',
});

const BUILDER_SESSION_TRAILER = /^Builder-session:\s*(.+)\s*$/im;
const REVIEWER_AGENT_ID_RE =
  /^bc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** @param {string} login */
export function isSharedReviewerLogin(login) {
  return SHARED_REVIEWER_LOGINS.includes(normalizeReviewerLogin(login));
}

/**
 * @param {{ body?: string, commitMessage?: string }} input
 */
export function resolveWriterAgentId(input = {}) {
  const msg = String(input.commitMessage ?? '');
  const trailer = msg.match(BUILDER_SESSION_TRAILER)?.[1]?.trim();
  if (trailer && REVIEWER_AGENT_ID_RE.test(trailer))
    return trailer.toLowerCase();
  const meta = parseAgentPrMetadata(input.body ?? '');
  const session = String(meta.builderSession ?? '').trim();
  if (session && REVIEWER_AGENT_ID_RE.test(session))
    return session.toLowerCase();
  return '';
}

/**
 * Derive reviewer family from trusted model or login — never from JSON alone.
 * @param {{ authorLogin?: string, reviewerModel?: string, declaredFamily?: string }} input
 */
export function resolveTrustedReviewerFamily(input = {}) {
  const login = normalizeReviewerLogin(input.authorLogin);
  if (isSharedReviewerLogin(login)) {
    return { ok: false, reason: 'shared-reviewer-login' };
  }
  const fromModel = input.reviewerModel
    ? modelFamily(String(input.reviewerModel))
    : '';
  const fromLogin = TRUSTED_REVIEWER_LOGIN_FAMILY[login] ?? '';
  const declared = String(input.declaredFamily ?? '').toLowerCase();

  if (fromModel) {
    if (declared && declared !== fromModel) {
      return { ok: false, reason: 'reviewer-family-model-mismatch' };
    }
    return { ok: true, family: fromModel, source: 'reviewer-model' };
  }
  if (fromLogin) {
    if (declared && declared !== fromLogin) {
      return { ok: false, reason: 'reviewer-family-login-mismatch' };
    }
    return { ok: true, family: fromLogin, source: 'reviewer-login' };
  }
  return { ok: false, reason: 'unverifiable-reviewer-family' };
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
 * @param {{ authorLogin?: string, writerAgentId?: string }} context
 */
export function validateAttestationPayload(raw, headSha, context = {}) {
  if (!raw || typeof raw !== 'object')
    return { ok: false, reason: 'not-object' };
  const verdict = String(raw.verdict ?? '').toUpperCase();
  if (verdict !== 'APPROVE')
    return { ok: false, reason: 'verdict-not-approve' };
  const attestedHead = String(raw.headSha ?? '').toLowerCase();
  if (!SHA40.test(attestedHead) || attestedHead !== headSha.toLowerCase()) {
    return { ok: false, reason: 'head-sha-mismatch' };
  }
  const writerFamily = String(raw.writerFamily ?? '').toLowerCase();
  if (!writerFamily) return { ok: false, reason: 'missing-writer-family' };

  const reviewerAgentId = String(raw.reviewerAgentId ?? '').toLowerCase();
  if (!REVIEWER_AGENT_ID_RE.test(reviewerAgentId)) {
    return { ok: false, reason: 'missing-or-invalid-reviewer-agent-id' };
  }
  const writerAgentId = String(
    raw.writerAgentId ?? context.writerAgentId ?? ''
  ).toLowerCase();
  if (writerAgentId && !REVIEWER_AGENT_ID_RE.test(writerAgentId)) {
    return { ok: false, reason: 'invalid-writer-agent-id' };
  }
  const resolvedWriterAgentId = String(
    context.writerAgentId ?? ''
  ).toLowerCase();
  if (
    resolvedWriterAgentId &&
    writerAgentId &&
    writerAgentId !== resolvedWriterAgentId
  ) {
    return { ok: false, reason: 'writer-agent-id-mismatch' };
  }
  const effectiveWriterAgentId = resolvedWriterAgentId || writerAgentId;
  if (effectiveWriterAgentId && reviewerAgentId === effectiveWriterAgentId) {
    return { ok: false, reason: 'same-agent-id' };
  }

  const trusted = resolveTrustedReviewerFamily({
    authorLogin: context.authorLogin,
    reviewerModel: String(raw.reviewerModel ?? ''),
    declaredFamily: String(raw.reviewerFamily ?? ''),
  });
  if (!trusted.ok) {
    return { ok: false, reason: trusted.reason };
  }
  const reviewerFamily = trusted.family;
  if (reviewerFamily === writerFamily) {
    return { ok: false, reason: 'same-family' };
  }
  return {
    ok: true,
    reviewerFamily,
    writerFamily,
    reviewerModel: String(raw.reviewerModel ?? ''),
    reviewerAgentId,
    writerAgentId: effectiveWriterAgentId,
    reviewedAt: String(raw.reviewedAt ?? ''),
    reviewerFamilySource: trusted.source,
  };
}

/**
 * GitHub formal APPROVE reviews from allowlisted non-shared logins (no JSON attestation).
 * @param {Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>} reviews
 * @param {string} headSha
 * @param {string} writerFamily
 * @param {ReadonlySet<string>} allow
 */
export function extractValidNativeApprovals(
  reviews,
  headSha,
  writerFamily,
  allow
) {
  const head = headSha.toLowerCase();
  /** @type {Array<{ authorLogin: string, submittedAt: string, reviewerFamily: string, reviewerFamilySource: string }>} */
  const out = [];
  for (const review of reviews ?? []) {
    if (String(review.state ?? '').toUpperCase() !== 'APPROVED') continue;
    if (String(review.commit_id ?? '').toLowerCase() !== head) continue;
    const authorLogin = review.user?.login ?? '';
    if (isSharedReviewerLogin(authorLogin)) continue;
    const login = normalizeReviewerLogin(authorLogin);
    if (!allow.has(login)) continue;
    const trusted = resolveTrustedReviewerFamily({
      authorLogin,
      reviewerModel: '',
      declaredFamily: '',
    });
    if (!trusted.ok) continue;
    if (trusted.family === writerFamily) continue;
    out.push({
      authorLogin,
      submittedAt: review.submitted_at ?? '',
      reviewerFamily: trusted.family,
      reviewerFamilySource: trusted.source ?? 'reviewer-login',
    });
  }
  return out;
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

  const writerAgentId = resolveWriterAgentId({
    body: pr.body,
    commitMessage: input.commitMessage,
  });
  if (!writerAgentId) {
    return {
      ok: false,
      mode: 'missing-writer-agent-id',
      reason: 'agent-pr-missing-builder-session-id',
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
    if (isSharedReviewerLogin(att.authorLogin)) continue;
    if (!allow.has(normalizeReviewerLogin(att.authorLogin))) continue;
    const validation = validateAttestationPayload(att.raw, headSha, {
      authorLogin: att.authorLogin,
      writerAgentId,
    });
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

  const nativeValid = extractValidNativeApprovals(
    input.reviews,
    headSha,
    writer.family,
    allow
  ).map(row => ({
    authorLogin: row.authorLogin,
    submittedAt: row.submittedAt,
    kind: /** @type {'native-review'} */ ('native-review'),
    validation: {
      ok: true,
      reviewerFamily: row.reviewerFamily,
      writerFamily: writer.family,
      reviewerFamilySource: row.reviewerFamilySource,
    },
  }));

  const attestationApprovals = valid.map(row => ({
    ...row,
    kind: /** @type {'attestation'} */ ('attestation'),
  }));

  const allApprovals = [...attestationApprovals, ...nativeValid].sort(
    (a, b) =>
      (Date.parse(a.submittedAt || '') || 0) -
      (Date.parse(b.submittedAt || '') || 0)
  );
  const latestApproval = allApprovals.at(-1);
  if (!latestApproval) {
    return {
      ok: false,
      mode: 'missing-attestation',
      reason: 'no-valid-cross-family-review',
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
    reason:
      latestApproval.kind === 'native-review'
        ? 'cross-family-native-review'
        : 'cross-family-attestation',
    writer,
    approval: latestApproval,
  };
}

/**
 * Example block reviewers paste into a PR comment or review body.
 * @param {{ headSha: string, writerFamily: string, reviewerFamily: string, writerAgentId: string, reviewerAgentId: string, reviewerModel?: string, prNumber?: number, reviewedAt?: string }} input
 */
export function formatCrossFamilyAttestation({
  headSha,
  writerFamily,
  reviewerFamily,
  writerAgentId,
  reviewerAgentId,
  reviewerModel = '',
  prNumber,
  reviewedAt = new Date().toISOString(),
}) {
  const payload = JSON.stringify({
    verdict: 'APPROVE',
    headSha,
    writerFamily,
    reviewerFamily,
    writerAgentId,
    reviewerAgentId,
    ...(reviewerModel ? { reviewerModel } : {}),
    ...(prNumber != null ? { prNumber } : {}),
    reviewedAt,
  });
  return `<!-- cross-family-review/v1 ${payload} -->`;
}
