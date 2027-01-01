/**
 * Capy (builder_family, risk_tier) lane admission (JOV-18433 / JOV-18479 / JOV-18672).
 * Shared parsers and risk classification for merge-queue enroll (sparse-checkout).
 * evaluateCrossFamilyLaneAdmission lives in cross-family-lane-admission.mjs.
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
 *
 * Capy login `capy-ai` comes from repo config:
 * scripts/lib/skill-pack-review-gate.mjs AGENT_REVIEWER = 'capy-ai[bot]'
 * scripts/lib/auto-ready-provenance.mjs CAPY_PR_AUTHOR = 'capy-ai[bot]'
 */
import { modelFamily, parseAgentPrMetadata } from './agent-pr-review.mjs';
import {
  normalizeReviewerLogin,
  resolveWriterFamily,
} from './cross-family-review.mjs';

const CODEX_STATE_RE = /<!--\s*codex-review-state:v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_ADVISORY_RE = /Advisory review by ([^,]+), a Capy agent/i;
const REVIEWER_MODEL_RE = /^\s*Reviewer-model:\s*(.+)\s*$/im;
const CAPY_SKILL_PACK_RE =
  /<!--\s*skill-pack-agent-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const ATTESTATION_RE = /<!--\s*cross-family-review\/v1\s+(\{[\s\S]*?\})\s*-->/i;
const CAPY_BADGE_RE =
  /<!--\s*capy-badge:start\s*-->[\s\S]*?<!--\s*capy-badge:end\s*-->/gi;
const CAPY_NO_ISSUES_RE = /\bCapy found no issues\b/i;
/** Summary counts potential issues; informational "left N note(s)" is not a finding. */
const CAPY_SUMMARY_FINDINGS_RE =
  /found \d+ potential issues?|needs a change|not approved yet|verdict:\s*not approved/i;
const CAPY_COUNTS_RE = /found (\d+) potential issues?(?:\s*\(([^)]+)\))?/i;
const CAPY_FINDING_MARKER_RE = /<!--\s*capy:finding:[^>]+\s*-->/i;
const KNOWN_REVIEWER_FAMILIES = new Set([
  'anthropic',
  'openai',
  'google',
  'zai',
  'moonshotai',
  'cursor',
  'xai',
]);

/** Logins that cannot start a Capy review. Counting them as in-flight stalls enroll. */
const NON_CAPY_TRIGGER_LOGINS = new Set([
  'cursor',
  'capy-ai',
  'jovie-ci-lane',
  'github-actions',
  'dependabot',
  'renovate',
  'chatgpt-codex-connector',
  'copilot-pull-request-reviewer',
  'gemini-code-assist',
  'greptile-apps',
]);

const HIGH_BLOCK_PATTERNS = Object.freeze([
  {
    id: 'auth-identity',
    test: /^(apps\/web\/lib\/(auth|claim)\/|apps\/web\/app\/(\(auth\)|signin|signup|claim|api\/claim|api\/auth|api\/dev\/test-auth)|apps\/web\/components\/features\/auth\/|apps\/web\/tests\/e2e\/smoke-auth\.spec\.ts$)/,
  },
  {
    id: 'billing-money',
    test: /^(apps\/web\/app\/api\/(stripe|stripe-connect|billing|merch|webhooks\/stripe)|apps\/web\/lib\/(stripe|billing|entitlements|merch)\/|apps\/web\/components\/.*billing|apps\/web\/tests\/.*\/(stripe|billing|entitlements))/,
  },
  {
    id: 'db-migrations',
    test: /^(apps\/web\/drizzle\/|apps\/web\/lib\/db\/|apps\/web\/drizzle\.config\.ts$|drizzle\.kit\.(mjs|js|ts)$)|(?:^|\/)[^/]+\.sql$/,
  },
  {
    id: 'security-middleware',
    test: /(^|\/)(next\.config\.[cm]?[jt]s|proxy\.ts|middleware\.[jt]s)$|security-headers|content-security-policy|(^|\/)csp\./i,
  },
  {
    id: 'merge-queue-admission',
    test: /(^|\/)(merge-queue-green-enroll\.yml|merge-queue-enroll-assertions\.mjs|cross-family-lane-admission\.mjs|capy-admission-policy\.mjs|lane-bindings-cross-family-enqueue\.mjs|merge-queue-backend\.mjs|merge-queue-guard\.mjs)$/,
  },
  {
    id: 'production-controller',
    test: /(^|\/)production-controller(-health)?\.yml$|(^|\/)(new-)?production-controller/,
  },
]);

/** Proven Capy review-bot login from repo config, not a guessed identity. */
export const CAPY_REVIEWER_LOGIN = 'capy-ai';

/** Lane admission accepts only Capy. Codex is not a fallback. */
export const LANE_CROSS_FAMILY_REVIEWER_LOGINS = Object.freeze([
  CAPY_REVIEWER_LOGIN,
]);

export const CODEX_CONNECTOR_LOGIN = 'chatgpt-codex-connector';

export const CAPY_HIGH_BLOCK_RULE_IDS = Object.freeze(
  HIGH_BLOCK_PATTERNS.map(rule => rule.id)
);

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

/** @param {string} login */
export function isCodexConnectorLogin(login) {
  return normalizeReviewerLogin(login) === CODEX_CONNECTOR_LOGIN;
}

/**
 * Only a connected human (Tim / itstimwhite and other non-bot members) can
 * start Capy. `cursor[bot]` and `capy-ai` mentions of `@capy review` do not.
 * @param {string} login
 */
export function isCapyTriggerAuthor(login) {
  const name = normalizeReviewerLogin(login);
  if (!name) return false;
  if (NON_CAPY_TRIGGER_LOGINS.has(name)) return false;
  if (/(^|-)bot$/.test(name)) return false;
  return true;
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
  return CAPY_SUMMARY_FINDINGS_RE.test(stripCapyReviewBadge(body));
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
 * Fail-closed High vs Medium parser for Capy summary bodies.
 * Missing breakdown on a findings summary is unknown (treated as High).
 * @param {string} body
 * @returns {{ findings: boolean, high: number, medium: number, unknown: boolean }}
 */
export function parseCapyFindingSeverity(body = '') {
  const text = stripCapyReviewBadge(body);
  if (!text) {
    return { findings: false, high: 0, medium: 0, unknown: false };
  }
  if (CAPY_NO_ISSUES_RE.test(text) && !capyReviewHasFindings(text)) {
    return { findings: false, high: 0, medium: 0, unknown: false };
  }
  const counts = text.match(CAPY_COUNTS_RE);
  if (counts) {
    const total = Number(counts[1]);
    const detail = String(counts[2] ?? '').toLowerCase();
    const high = Number(detail.match(/(\d+)\s*high/)?.[1] ?? 0);
    const medium = Number(detail.match(/(\d+)\s*medium/)?.[1] ?? 0);
    if (total === 0) {
      return { findings: false, high: 0, medium: 0, unknown: false };
    }
    if (detail && high + medium === total) {
      return { findings: true, high, medium, unknown: false };
    }
    if (detail && high + medium > 0) {
      return {
        findings: true,
        high,
        medium,
        unknown: high + medium < total,
      };
    }
    return { findings: true, high: 0, medium: 0, unknown: true };
  }
  if (capyReviewHasFindings(text)) {
    return { findings: true, high: 0, medium: 0, unknown: true };
  }
  return { findings: false, high: 0, medium: 0, unknown: false };
}

/**
 * Thread severity. Unlabeled finding markers fail closed as `unknown` (High).
 * @param {string} body
 * @returns {'high' | 'medium' | 'unknown'}
 */
export function parseCapyThreadSeverity(body = '') {
  const text = String(body ?? '');
  if (
    /\b(severity|priority|level)\s*[:\-]\s*high\b/i.test(text) ||
    /\*\*\s*high\s*\*\*/i.test(text) ||
    /###\s*high\b/i.test(text) ||
    /\bhigh\s+(potential\s+)?(issue|finding)\b/i.test(text)
  ) {
    return 'high';
  }
  if (
    /\b(severity|priority|level)\s*[:\-]\s*(medium|low)\b/i.test(text) ||
    /\*\*\s*(medium|low)\s*\*\*/i.test(text) ||
    /###\s*(medium|low)\b/i.test(text) ||
    /\bmedium\s+(potential\s+)?(issue|finding)\b/i.test(text)
  ) {
    return 'medium';
  }
  return 'unknown';
}

/**
 * @param {string[] | undefined} files
 * @returns {{ high: boolean, reasons: string[] }}
 */
export function classifyCapyAdmissionRisk(files = []) {
  const reasons = [];
  for (const file of files ?? []) {
    const path = String(file ?? '').trim();
    if (!path) continue;
    for (const rule of HIGH_BLOCK_PATTERNS) {
      if (rule.test.test(path) && !reasons.includes(rule.id)) {
        reasons.push(rule.id);
      }
    }
  }
  return { high: reasons.length > 0, reasons };
}

/**
 * @param {{ body?: string, authorLogin?: string, headRefName?: string } | undefined} pr
 * @param {string} [commitMessage]
 */
export function isGrokBuilder(pr = {}, commitMessage = '') {
  const body = String(pr?.body ?? '');
  const writer = resolveWriterFamily({ body, commitMessage }).family;
  const meta = parseAgentPrMetadata(body);
  const family = writer || meta.builderFamily || modelFamily(meta.builderModel);
  return (
    family === 'xai' ||
    /grok|xai/i.test(family) ||
    /grok|xai/i.test(meta.builderModel)
  );
}

/**
 * Unresolved Capy finding threads (`<!-- capy:finding:… -->`). Original commit
 * may predate the enrollee head when GitHub re-pins; unresolved findings still hold
 * when they are High (or unlabeled) on a high-risk path.
 * @param {Array<{ isResolved?: boolean, isOutdated?: boolean, commitOid?: string, authorLogin?: string, body?: string }> | undefined} threads
 */
export function capyUnresolvedFindingThreads(threads) {
  return capyUnresolvedFindingAssessments(threads).length > 0;
}

/** @param {Array<{ isResolved?: boolean, isOutdated?: boolean, authorLogin?: string, body?: string }> | undefined} threads */
export function capyUnresolvedFindingAssessments(threads) {
  const items = [];
  for (const thread of threads ?? []) {
    if (thread?.isResolved || thread?.isOutdated) continue;
    if (!isCapyReviewerLogin(thread.authorLogin ?? '')) continue;
    if (!CAPY_FINDING_MARKER_RE.test(String(thread.body ?? ''))) continue;
    items.push({
      severity: parseCapyThreadSeverity(thread.body ?? ''),
      body: String(thread.body ?? ''),
    });
  }
  return items;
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
  if (!name) {
    // Live Capy "no issues" bodies name no model. The capy-ai login is provenance.
    return { ok: true, family: '', model: '', native: true };
  }
  if (
    normalizeReviewerLogin(name) === CODEX_CONNECTOR_LOGIN ||
    /chatgpt-codex-connector/i.test(name)
  ) {
    return { ok: false, reason: 'capy-review-codex-connector' };
  }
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

export function latestCapyReviewAtOnHead(reviews, headSha) {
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
 * Count formal Capy reviews (each `@capy review` round). Used for the 2-round cap.
 * @param {Array<{ user?: { login?: string }, state?: string }> | undefined} reviews
 */
export function capyReviewRoundCount(reviews) {
  let rounds = 0;
  for (const review of reviews ?? []) {
    if (!isCapyReviewerLogin(review?.user?.login ?? '')) continue;
    const state = String(review.state ?? '').toUpperCase();
    if (state !== 'APPROVED' && state !== 'COMMENTED') continue;
    rounds += 1;
  }
  return rounds;
}

/**
 * @param {Array<{
 *   isResolved?: boolean,
 *   isOutdated?: boolean,
 *   comments?: { nodes?: Array<{
 *     author?: { login?: string },
 *     body?: string,
 *     originalCommit?: { oid?: string },
 *   }> },
 * }> | null | undefined} nodes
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
 * @param {{ nodes?: Array<{ path?: string }>, pageInfo?: { hasNextPage?: boolean } } | null | undefined} files
 */
export function mapGraphqlChangedFiles(files) {
  const nodes = files?.nodes ?? [];
  return {
    files: nodes.map(node => String(node?.path ?? '')).filter(Boolean),
    filesTruncated: Boolean(files?.pageInfo?.hasNextPage),
  };
}
