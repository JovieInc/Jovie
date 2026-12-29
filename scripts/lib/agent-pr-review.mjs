/**
 * Agent PR review contract (JOV-18433): builder metadata on the PR, a reviewer from
 * another model family (never self-review), reproduction-gated findings, at most
 * two review rounds. Review stays advisory; deterministic checks own merge.
 */
import { isAgentBranch } from './ci-branching-guard.mjs';

export const SCHEMA = 'jovie-agent-pr-review/v1';
export const METRIC_LOG_PREFIX = 'agent-pr-review-metric/v1';
export const MAX_REVIEW_ROUNDS = 2;
export const REVIEW_PENDING_NOTE =
  'review pending: no other family on included capacity';
export const AGENT_PR_REVIEW_ADVISORY_CHECK_NAME =
  'Agent PR review metadata (advisory)';

const BUILDER_MODEL = /^\s*Builder-model:\s*(.+)\s*$/im;
const BUILDER_FAMILY = /^\s*Builder-family:\s*(.+)\s*$/im;
const REVIEW_ROUND = /^\s*Review-round:\s*(\d+)\s*$/im;
const REVIEWER_MODEL = /^\s*Reviewer-model:\s*(.+)\s*$/im;
const REVIEWER_FAMILY = /^\s*Reviewer-family:\s*(.+)\s*$/im;
const BUILDER_SESSION = /^\s*Builder-session:\s*(.+)\s*$/im;
const REVIEW_PENDING = /^\s*Review-pending:\s*(.+)\s*$/im;
const BUILDER_JSON = /<!--\s*agent-pr-builder\/v1\s+(\{[\s\S]*?\})\s*-->/i;

/** Gateway family slugs for advisory review on included capacity (no concrete model ids). */
export const DEFAULT_REVIEWER_MODELS = Object.freeze([
  'vercel-ai-gateway/zai',
  'vercel-ai-gateway/anthropic',
  'vercel-ai-gateway/xai',
  'vercel-ai-gateway/openai',
]);

const REPRO_PATTERNS = [
  /```[\s\S]*?```/,
  /\bfailing command:\s*`[^`]+`/i,
  /\bexpected\b.*\bactual\b/i,
  /https:\/\/github\.com\/[^\s)]+\/actions\/runs\/\d+/i,
  /\bpnpm\b[^\n]*\b(test|vitest|node --test)/i,
  /\bnode --test\b/i,
  /\bcurl\b[^\n]+/i,
  /repro(?:duction)?\s*:/i,
  /LLM-REVIEW:\s*FAIL/i,
];

/**
 * Model family for builder/reviewer separation (broader than provider slug alone).
 * @param {string} model
 */
export function modelFamily(model) {
  const text = String(model ?? '').trim();
  if (!text) return '';
  const parts = text.split('/').filter(Boolean);
  if (parts[0] === 'vercel-ai-gateway' && parts[1])
    return parts[1].toLowerCase();
  if (
    parts.length >= 2 &&
    /^(anthropic|openai|xai|google|zai|moonshotai)$/i.test(parts[0])
  ) {
    return parts[0].toLowerCase();
  }
  if (/claude|opus|sonnet|haiku|fable/i.test(text)) return 'anthropic';
  if (/gpt|openai|sol|astra|luna|terra|codex/i.test(text)) return 'openai';
  if (/grok|xai/i.test(text)) return 'xai';
  if (/gemini|google/i.test(text)) return 'google';
  if (/glm|zai/i.test(text)) return 'zai';
  if (/kimi|moonshot/i.test(text)) return 'moonshotai';
  if (/composer/i.test(text)) return 'cursor';
  return (parts[0] ?? text).toLowerCase();
}

/** @param {string} body */
export function parseAgentPrMetadata(body = '') {
  const jsonMatch = body.match(BUILDER_JSON);
  /** @type {{ model?: string, family?: string, session?: string }} */
  let embedded = {};
  if (jsonMatch) {
    try {
      embedded = JSON.parse(jsonMatch[1]);
    } catch {
      embedded = {};
    }
  }
  const line = (re, index = 1) => body.match(re)?.[index]?.trim();
  return {
    builderModel: line(BUILDER_MODEL) || embedded.model || '',
    builderFamily:
      line(BUILDER_FAMILY) ||
      embedded.family ||
      modelFamily(embedded.model ?? ''),
    reviewRound: Number(line(REVIEW_ROUND) || '1') || 1,
    reviewerModel: line(REVIEWER_MODEL) || '',
    reviewerFamily: line(REVIEWER_FAMILY) || '',
    builderSession: line(BUILDER_SESSION) || embedded.session || '',
    reviewPending: line(REVIEW_PENDING) || '',
  };
}

/** @param {{ headRefName?: string, authorLogin?: string }} [input] */
export function isAgentPullRequest({ headRefName, authorLogin = '' } = {}) {
  if (headRefName?.startsWith('cursor/')) return true;
  if (isAgentBranch(headRefName)) return true;
  if (/bot$/i.test(authorLogin) && headRefName?.includes('jov-')) return true;
  return false;
}

const BUILDER_ENV_KEYS = [
  'JOVIE_BUILDER_MODEL',
  'CURSOR_AGENT_MODEL',
  'COMPOSER_MODEL',
  'AGENT_MODEL',
];

/** @param {NodeJS.ProcessEnv} [env] */
export function inferBuilderFromEnv(env = process.env) {
  for (const key of BUILDER_ENV_KEYS) {
    const model = env[key]?.trim();
    if (model) {
      return {
        model,
        family: modelFamily(model),
        session:
          env.AGENT_SESSION_ID?.trim() || env.CURSOR_AGENT_ID?.trim() || '',
      };
    }
  }
  return null;
}

/**
 * @param {{ model: string, family?: string, session?: string, reviewRound?: number }} input
 */
export function formatBuilderMetadataBlock(input) {
  const model = input.model?.trim();
  if (!model) return '';
  const family = (input.family || modelFamily(model)).trim();
  const round = input.reviewRound ?? 1;
  const lines = [
    '## Agent builder',
    '',
    `Builder-model: ${model}`,
    `Builder-family: ${family}`,
    `Review-round: ${round}`,
  ];
  if (input.session) lines.push(`Builder-session: ${input.session}`);
  const payload = JSON.stringify({
    model,
    family,
    ...(input.session ? { session: input.session } : {}),
  });
  lines.push('', `<!-- agent-pr-builder/v1 ${payload} -->`);
  return `${lines.join('\n')}\n`;
}

/**
 * @param {{ headRefName?: string, body?: string, authorLogin?: string }} input
 */
export function missingBuilderMetadata(input) {
  if (!isAgentPullRequest(input)) return [];
  const meta = parseAgentPrMetadata(input.body ?? '');
  const missing = [];
  if (!meta.builderModel) missing.push('Builder-model');
  if (!meta.builderFamily) missing.push('Builder-family');
  return missing;
}

/**
 * @param {{
 *   builderModel?: string,
 *   builderFamily?: string,
 *   builderSessionId?: string,
 *   reviewerModel?: string,
 *   reviewerSessionId?: string,
 *   candidates?: readonly string[],
 *   available?: (model: string) => boolean,
 * }} input
 */
export function selectReviewer({
  builderModel = '',
  builderFamily = '',
  builderSessionId = '',
  reviewerModel = '',
  reviewerSessionId = '',
  candidates = DEFAULT_REVIEWER_MODELS,
  available = () => true,
} = {}) {
  const builderFam = builderFamily || modelFamily(builderModel);
  const pick = (model, status = 'assigned') => ({
    model,
    family: modelFamily(model),
    status,
  });

  const rejectSameFamily =
    reviewerModel && builderFam && modelFamily(reviewerModel) === builderFam;
  const rejectSelf =
    reviewerModel &&
    (reviewerModel === builderModel ||
      (builderSessionId &&
        reviewerSessionId &&
        builderSessionId === reviewerSessionId));
  if (reviewerModel && !rejectSameFamily && !rejectSelf) {
    return { ...pick(reviewerModel), reassigned: false };
  }
  if (reviewerModel && (rejectSameFamily || rejectSelf)) {
    const reassigned = selectReviewer({
      builderModel,
      builderFamily: builderFam,
      builderSessionId,
      candidates,
      available,
    });
    return {
      ...reassigned,
      reassigned: reassigned.status === 'assigned',
      rejectedReviewer: reviewerModel,
      rejectedReason: rejectSelf ? 'self-review' : 'same-family',
    };
  }

  const pool = candidates.filter(
    model =>
      available(model) &&
      modelFamily(model) !== builderFam &&
      model !== builderModel
  );
  if (!pool.length) {
    return {
      model: '',
      family: '',
      status: 'pending-no-family',
      note: REVIEW_PENDING_NOTE,
    };
  }
  return pick(pool[0]);
}

/** @param {string} text */
export function findingHasReproduction(text) {
  const body = String(text ?? '').trim();
  if (!body) return false;
  return REPRO_PATTERNS.some(pattern => pattern.test(body));
}

/** @param {string} text */
export function classifyFinding(text) {
  return findingHasReproduction(text) ? 'defect' : 'note';
}

/**
 * @param {{ round?: number, findings?: Array<{ text?: string, classification?: string }> }} input
 */
export function decideRoundCap({ round = 1, findings = [] } = {}) {
  const defects = findings.filter(
    f => (f.classification ?? classifyFinding(f.text ?? '')) === 'defect'
  );
  if (round > MAX_REVIEW_ROUNDS) {
    return {
      action: 'open-follow-up',
      defects,
      notes: findings.filter(f => !defects.includes(f)),
    };
  }
  if (round >= MAX_REVIEW_ROUNDS && defects.length) {
    return {
      action: 'proceed-on-checks',
      defects,
      note: 'Round cap reached; unresolved defects need a follow-up issue.',
    };
  }
  return { action: 'continue', defects };
}

/**
 * @param {{
 *   prNumber: number | string,
 *   prUrl?: string,
 *   round: number,
 *   findings: Array<{ text: string, classification?: string }>,
 * }} input
 */
export function buildFollowUpIssueBody(input) {
  const lines = input.findings
    .filter(f => (f.classification ?? classifyFinding(f.text)) === 'note')
    .map(f => `- ${f.text.trim().slice(0, 500)}`);
  const defects = input.findings
    .filter(f => (f.classification ?? classifyFinding(f.text)) === 'defect')
    .map(f => `- ${f.text.trim().slice(0, 500)}`);
  return [
    `Follow-up from agent PR #${input.prNumber} after review round ${input.round}.`,
    input.prUrl ? `PR: ${input.prUrl}` : '',
    '',
    'Remaining non-reproduced or disputed findings:',
    ...(lines.length ? lines : ['- (none)']),
    '',
    'Unresolved defects after the round cap:',
    ...(defects.length ? defects : ['- (none)']),
    '',
    'Merge proceeds on deterministic required checks only.',
  ]
    .filter(Boolean)
    .join('\n');
}

export const REVIEW_AUTOMATION_PROMPT = [
  'Review PRs built by another model family. Never review your own session or model.',
  'Report a release-blocking defect only with its reproduction: a failing command and output, a failing test, or a CI run link.',
  'Findings without reproduction are notes, not blockers. Finish within two review rounds; after round two, open one follow-up Linear issue and let deterministic checks decide merge.',
].join(' ');

/**
 * @param {{
 *   headRefName?: string,
 *   body?: string,
 *   authorLogin?: string,
 *   candidates?: readonly string[],
 *   available?: (model: string) => boolean,
 * }} input
 */
export function evaluateAgentPrReview(input) {
  const meta = parseAgentPrMetadata(input.body ?? '');
  const missing = missingBuilderMetadata(input);
  const reviewer = selectReviewer({
    builderModel: meta.builderModel,
    builderFamily: meta.builderFamily,
    builderSessionId: meta.builderSession,
    reviewerModel: meta.reviewerModel,
    candidates: input.candidates,
    available: input.available,
  });
  return {
    schema: SCHEMA,
    agentPr: isAgentPullRequest(input),
    missingBuilderFields: missing,
    metadata: meta,
    reviewer,
    ok:
      !input.headRefName || !isAgentPullRequest(input) || missing.length === 0,
  };
}
