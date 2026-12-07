// Pre-promotion Golden Path gate (founder rule, 2026-11-28):
//
//   "If something lands on production that is golden path, it should be
//    certified... if a person can't pay for it, then it should fail."
//
// Production promotion of a SHA needs a staging receipt, and the staging
// receipt is written after allowed admission: pass, uncommissioned or bypass:
//
//   pass        the Golden Path walk passed on staging serving exactly the SHA
//   uncommissioned  the never-accepted whole-flow qualification failed; keep
//                   its failure/repair open, admit under the pre-MVP policy
//   superseded  staging moved to another SHA mid-walk; no verdict for this SHA
//               (neutral: not a pass, not a Golden Path failure)
//   bypass      the walk failed, but the candidate commit carries a
//               `Golden-Path-Repair: JOV-<n>` trailer naming an OPEN Linear
//               issue labelled `golden-path-repair` (opened by this gate). The
//               fix for the broken path must be able to land; the audit record
//               is the control.
//   blocked     the walk failed and no valid bypass applies
//
// Commissioning is a product policy state, not a repair bypass. Bots and
// agents may use the existing repair trailer once the guarantee is commissioned.

import {
  commissioningProblem,
  qualificationIsUncommissioned,
} from './golden-path-commissioning.mjs';

export const WALK_SCHEMA = 'jovie.golden-path-walk/v1';
export const AUDIT_SCHEMA = 'jovie.golden-path-bypass-audit/v1';
export const GATE_SCHEMA = 'jovie.golden-path-staging-gate/v1';
/** Fingerprint of the single deduped Linear repair issue. */
export const REPAIR_FINGERPRINT = 'golden-path-staging-walk';
/** Label that proves a Linear issue was opened by this gate. */
export const REPAIR_LABEL = 'golden-path-repair';

const SHA = /^[0-9a-f]{40}$/;
const TRAILER = /^Golden-Path-Repair:[ \t]*(JOV-[1-9][0-9]*)[ \t]*$/i;
const TRAILER_LIKE = /^[A-Za-z][A-Za-z0-9-]*:[ \t]+\S/;
const TRAILER_ANY = /^Golden-Path-Repair:/i;
const TERMINAL_STATE_TYPES = new Set(['completed', 'canceled']);

/**
 * The repair issue named by the commit's trailer block (its last paragraph),
 * or null. Two different issues, a malformed value, or a trailer anywhere but
 * the trailer block never count.
 * @param {string | null | undefined} message
 * @returns {{issue: string | null, reason: string | null}}
 */
export function parseRepairTrailer(message) {
  const paragraphs = String(message ?? '')
    .replace(/\r\n/g, '\n')
    .trimEnd()
    .split(/\n{2,}/);
  // The trailer block is the last paragraph plus any directly preceding
  // paragraph made only of `Key: value` lines (a squash merge appends its own
  // Co-authored-by paragraph after the PR body's trailers).
  const block = [];
  if (paragraphs.length > 1) {
    block.push(paragraphs.pop());
    for (const paragraph of paragraphs.slice(1).reverse()) {
      if (!paragraph.split('\n').every(line => TRAILER_LIKE.test(line))) break;
      block.push(paragraph);
    }
  }
  const lines = block.flatMap(paragraph => paragraph.split('\n'));
  const mentions = lines.filter(line => TRAILER_ANY.test(line));
  const valid = mentions
    .map(line => TRAILER.exec(line)?.[1]?.toUpperCase())
    .filter(Boolean);
  if (mentions.length === 0) return { issue: null, reason: 'no_trailer' };
  if (valid.length !== mentions.length)
    return { issue: null, reason: 'malformed_trailer' };
  if (new Set(valid).size !== 1)
    return { issue: null, reason: 'conflicting_trailers' };
  return { issue: valid[0], reason: null };
}

/**
 * A repair issue may justify a bypass only while it is open and carries the
 * label this gate puts on the issues it opens.
 * @param {{identifier?: string, state?: {type?: string}, labels?: string[]} | null | undefined} issue
 * @param {string} expectedIdentifier
 * @returns {string | null} the reason it is not valid, or null when valid
 */
export function repairIssueProblem(issue, expectedIdentifier) {
  if (!issue) return 'issue_not_found';
  if (
    String(issue.identifier ?? '').toUpperCase() !==
    String(expectedIdentifier).toUpperCase()
  )
    return 'issue_identifier_mismatch';
  if (!issue.state?.type || TERMINAL_STATE_TYPES.has(issue.state.type))
    return 'issue_closed';
  if (!(issue.labels ?? []).includes(REPAIR_LABEL)) return 'issue_wrong_label';
  return null;
}

/**
 * Decide the gate. Pure: the caller fetches the commit message and the issue.
 * @param {{
 *   sha: string,
 *   deploymentId?: string,
 *   walk: {schema?: string, state?: string, failingStep?: string, expectedSha?: string, observedSha?: string, observedDeploymentId?: string, steps?: string[], unavailableReason?: string} | null,
 *   commitMessage?: string,
 *   repairIssue?: object | null,
 *   issueLookupFailed?: boolean,
 *   commissioning?: object,
 * }} input
 * @returns {{decision: string, reason: string, failingStep: string,
 *   repairIssue: string | null}}
 */
export function decideGate({
  sha,
  deploymentId = undefined,
  walk,
  commitMessage = '',
  repairIssue = null,
  issueLookupFailed = false,
  commissioning,
}) {
  const failingStep = String(walk?.failingStep ?? '') || 'walk-did-not-report';
  if (!SHA.test(String(sha ?? '')))
    return blocked('invalid_sha', failingStep, null);
  const policyProblem =
    commissioning === undefined ? null : commissioningProblem(commissioning);
  if (policyProblem)
    return blocked('invalid_commissioning_policy', failingStep, null);
  if (walk?.schema !== undefined && walk.schema !== WALK_SCHEMA)
    return blocked('unknown_walk_schema', failingStep, null);
  if (walk?.state === 'passed') {
    // A pass is only a pass for the exact candidate.
    if (
      walk.expectedSha !== sha ||
      walk.observedSha !== sha ||
      (deploymentId !== undefined && walk.observedDeploymentId !== deploymentId)
    )
      return blocked('pass_not_bound_to_candidate', failingStep, null);
    return {
      decision: 'pass',
      reason: 'walk_passed',
      failingStep: '',
      repairIssue: null,
    };
  }
  if (walk?.state === 'superseded') {
    return {
      decision: 'superseded',
      reason: 'alias_moved_on',
      failingStep: '',
      repairIssue: null,
    };
  }
  // Only the unfinished journey is report-only. Surface health, deployment
  // identity, missing infrastructure results and malformed receipts still block.
  if (
    qualificationIsUncommissioned(commissioning) &&
    ['failed', 'unavailable'].includes(walk?.state) &&
    (walk.state !== 'unavailable' ||
      /^[a-z][a-z0-9-]+$/u.test(walk.unavailableReason ?? '')) &&
    Array.isArray(walk?.steps) &&
    walk.steps.includes('surface') &&
    walk.expectedSha === sha &&
    walk.observedSha === sha &&
    /^dpl_[A-Za-z0-9]+$/u.test(deploymentId ?? '') &&
    walk.observedDeploymentId === deploymentId &&
    ['signup-shell', 'claim-checkout'].includes(failingStep)
  )
    return {
      decision: 'uncommissioned',
      reason: 'no_accepted_production_baseline',
      failingStep,
      repairIssue: null,
    };
  // failed, missing or malformed: the walk did not prove the path.
  const trailer = parseRepairTrailer(commitMessage);
  if (!trailer.issue) return blocked(trailer.reason, failingStep, null);
  if (issueLookupFailed)
    return blocked('issue_lookup_failed', failingStep, trailer.issue);
  const problem = repairIssueProblem(repairIssue, trailer.issue);
  if (problem) return blocked(problem, failingStep, trailer.issue);
  return {
    decision: 'bypass',
    reason: 'repair_trailer_valid',
    failingStep,
    repairIssue: trailer.issue,
  };
}

function blocked(reason, failingStep, repairIssue) {
  return { decision: 'blocked', reason, failingStep, repairIssue };
}

/** Audit record for a bypass: written as an artifact and a Linear comment. */
export function buildBypassAudit({
  sha,
  repairIssue,
  failingStep,
  runUrl,
  actor,
  commitAuthor,
  now = new Date(),
}) {
  return {
    schema: AUDIT_SCHEMA,
    sha,
    repairIssue,
    failingStep,
    walkRunUrl: runUrl,
    actor,
    commitAuthor,
    recordedAt: now.toISOString(),
  };
}

export function auditComment(audit) {
  return [
    `Golden Path bypass used by \`${audit.sha}\` (trailer \`Golden-Path-Repair: ${audit.repairIssue}\`).`,
    '',
    `- Failing step: \`${audit.failingStep}\``,
    `- Walk run: ${audit.walkRunUrl}`,
    `- Commit author: ${audit.commitAuthor}`,
    `- Workflow actor: ${audit.actor}`,
    `- Recorded: ${audit.recordedAt}`,
    '',
    'The staging receipt was written although the walk failed, so production can promote this fix. The walk is still red, and this issue stays open and closes itself when a later walk passes.',
  ].join('\n');
}

/** Titles name the failing step and SHA at open time; the body is refreshed. */
export function repairTitle({ failingStep, sha, admission = 'blocked' }) {
  return `Golden Path ${admission === 'uncommissioned' ? 'uncommissioned' : 'blocked'} at ${failingStep} on ${String(sha).slice(0, 10)} (${REPAIR_FINGERPRINT})`;
}

export function repairDescription({
  failingStep,
  sha,
  runUrl,
  reason,
  admission = 'blocked',
  walkState = 'failed',
  unavailableReason = '',
}) {
  return [
    'Source-workflow: production-release.yml (staging-golden-path-gate)',
    '',
    '## What broke',
    `The pre-promotion Golden Path walk (homepage, signup shell, paid Stripe TEST checkout, activation) ${walkState === 'unavailable' ? `was unavailable (${unavailableReason})` : 'failed'} at step \`${failingStep}\` on staging serving \`${sha}\`. ${admission === 'uncommissioned' ? 'This pre-MVP qualification has no accepted production baseline, so the unqualified walk remains visible and repairable without holding production. Independent correctness and runtime gates still apply.' : 'Production promotion is held while this commissioned qualification is red.'}`,
    '',
    `Gate reason: ${reason}`,
    '',
    '## Run',
    runUrl,
    '',
    '## Landing the fix',
    `Put \`Golden-Path-Repair: <this issue key>\` in the trailer block of the fix commit. While this issue is open and labelled \`${REPAIR_LABEL}\`, that commit may be promoted despite the red walk; the use is audited here. This issue closes by itself when a walk passes.`,
    '',
    '## Definition of done',
    '- The next Golden Path walk on staging passes with no retry. That closes this issue.',
    '- Verify the exact-SHA walk receipt has `state: passed` and all three completed steps. A green reporter job or uncommissioned admission is not a passing qualification.',
  ].join('\n');
}

/**
 * Read one Linear issue by identifier (JOV-123): state type and label names.
 * @param {{identifier: string, request: Function, apiKey: string, fetchImpl?: Function}} input
 */
export async function fetchLinearIssue({
  identifier,
  request,
  apiKey,
  fetchImpl,
}) {
  const result = await request(
    {
      query: `query GoldenPathRepairIssue($id: String!) {
        issue(id: $id) {
          id identifier url
          state { type name }
          labels(first: 50) { nodes { name } }
        }
      }`,
      variables: { id: identifier },
      apiKey,
      fetchImpl,
    },
    'golden_path_issue_lookup'
  );
  if (!result.ok) {
    // Linear answers an unknown identifier with a GraphQL error; that is
    // "not found", not an outage.
    const notFound =
      result.reason === 'golden_path_issue_lookup_graphql_error' &&
      JSON.stringify(result.body ?? '').includes('not found');
    return notFound
      ? { ok: true, issue: null }
      : { ok: false, reason: result.reason };
  }
  const node = result.data?.issue;
  if (!node) return { ok: true, issue: null };
  return {
    ok: true,
    issue: {
      id: node.id,
      identifier: node.identifier,
      url: node.url,
      state: node.state,
      labels: (node.labels?.nodes ?? []).map(label => label.name),
    },
  };
}
