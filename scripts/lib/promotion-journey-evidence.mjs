// Promotion gate for golden-path journey evidence (extends JOV-5937;
// release-integrity repair 2, founder decision 2026-10-21).
//
// A candidate whose range artifact (`jovie.release-range-risk/v1`) affects
// a golden-path consequence, or is unknown, requires (once commissioned) successful,
// exact-candidate evidence for BOTH the auth and billing journeys, produced by
// a run that actually executed them. Never counted: dispatch success, skipped
// tests, mocked providers, expired quarantine exclusions, exit-0 placeholders,
// future-dated evidence, evidence for a different SHA.
//
// Evidence is keyed by its inputs, not a clock (Tim, 2026-11-28: "a
// certification shouldn't expire unless the code changes"). The dependency
// key is the exact candidate SHA the journeys ran on: the whole tree, tests
// and workflow included. A different candidate is different code and needs
// its own run; the same candidate keeps its evidence however long it waits.
// Every promotion re-judges the evidence under the current policy, and a
// failed rerun on the same SHA still supersedes an earlier pass.
//
// Evidence schema `jovie.journey-evidence/v1`:
//   { schema, journey: 'auth'|'billing', candidateSha, deploymentSha?,
//     source: 'playwright-run', runId, runUrl, conclusion: 'success',
//     completedAt (ISO), tests: { total, passed, failed, skipped },
//     providers: [{ name, mode }], quarantinedExclusions: [{ path, expiresAt }] }
//
// Pre-promotion gating lives here. Post-deploy smoke/recovery is separate
// (production-controller). The only bypass is a MANUAL recovery override
// receipt with a named human approver and reason; it is never automatic.
// Before the complete E2E guarantee is commissioned, this qualification reports
// its failures as uncommissioned. Independent correctness gates are unchanged.

import {
  commissioningProblem,
  qualificationIsUncommissioned,
} from './golden-path-commissioning.mjs';

export const EVIDENCE_SCHEMA = 'jovie.journey-evidence/v1';
export const OVERRIDE_SCHEMA = 'jovie.promotion-recovery-override/v1';
export const GATE_SCHEMA = 'jovie.promotion-journey-gate/v1';
export const JOURNEY_POLICY_VERSION =
  'jovie.promotion-journey-policy/2026-12-06.1';
export const REQUIRED_JOURNEYS = ['auth', 'billing'];
const CLOCK_SKEW_MS = 5 * 60 * 1000;
export const OVERRIDE_TTL_MS = 60 * 60 * 1000;
const EXECUTING_SOURCES = new Set(['playwright-run']);
const SHA = /^[0-9a-f]{40}$/;
const AUTOMATION_APPROVER =
  /bot|github-actions|automation|system|claude|agent|hermes/i;

// Bounded consequence mapping over the existing range-risk receipt, not a
// replacement risk classifier. These surfaces still select the Web lane, medium
// release evidence and exact-route browser/visual checks. Auth and billing
// journeys block only a release that can reach auth, billing or signup (Tim,
// 2026-11-06), so the COMPLETE range must be leaf pages outside those flows.
// This is an allowlist of pages that hold no claim, signup or checkout form;
// the name check is only a backstop. Profile pages stay out: their templates
// and loaders carry the claim footer and owner state under ordinary names.
const JOURNEY_FREE_UI_SURFACE =
  /^apps\/web\/(?:app\/\(marketing\)\/(?:(?:about|alternatives|api-versioning|blog|changelog|cli|compare|developers|engineering|integrations|proof|support|voice)\/|artist-profiles\/page\.tsx$)|screenshot-catalog\/)/;
const JOURNEY_PROTECTED_PATH =
  /auth|billing|buy|checkout|claim|cta|donate|handle|invite|join|layout|log-?in|onboarding|owner|pay|plans?\b|pricing|register|sign|start|stripe|subscri|tip|upgrade|waitlist/i;

function isJourneyFreeUiPath(path) {
  return (
    typeof path === 'string' &&
    JOURNEY_FREE_UI_SURFACE.test(path) &&
    !JOURNEY_PROTECTED_PATH.test(path)
  );
}

export function journeysRequired(range) {
  if (!range || range.schema !== 'jovie.release-range-risk/v1') return true;
  if (
    typeof range.candidateSha !== 'string' ||
    !SHA.test(range.candidateSha) ||
    typeof range.baseDeployedSha !== 'string' ||
    !SHA.test(range.baseDeployedSha) ||
    range.unknown !== false
  )
    return true;
  const a = range.affects;
  if (
    !a ||
    [
      'auth',
      'billing',
      'publicUi',
      'proxy',
      'database',
      'config',
      'automation',
      'ci',
      'agent',
      'unknown',
    ].some(key => typeof a[key] !== 'boolean')
  )
    return true;
  // Shared runtime/config and activation include the dependencies of claim,
  // auth and billing even when the coarse receipt names neither directly.
  if (
    a.auth === true ||
    a.billing === true ||
    a.proxy === true ||
    a.database === true ||
    a.config === true ||
    a.automation === true ||
    a.unknown === true
  )
    return true;
  if (a.publicUi !== true) return false;

  // Never infer marketing independence from publicUi alone, a directory
  // prefix, the newest commit, or a missing/contradictory path receipt.
  return !(
    range.baseDeployedSha !== range.candidateSha &&
    range.level === 'medium' &&
    a.ci === false &&
    a.agent === false &&
    Array.isArray(range.unknownReasons) &&
    range.unknownReasons.length === 0 &&
    Array.isArray(range.matchedRuleIds) &&
    range.matchedRuleIds.length === 1 &&
    range.matchedRuleIds[0] === 'public-ui' &&
    range.requiresPreview === true &&
    range.requiresSmoke === false &&
    range.blocksUnattended === false &&
    Array.isArray(range.paths) &&
    range.paths.length > 0 &&
    range.paths.every(
      row =>
        row?.class === 'public-ui' &&
        row.level === 'medium' &&
        isJourneyFreeUiPath(row.path)
    )
  );
}

// The legacy auth/billing receipts qualify one combined E2E spec. Independent
// auth, billing, security and migration checks are outside this policy.
export function blockingJourneyEvidenceRequired(range, commissioning) {
  return (
    journeysRequired(range) && !qualificationIsUncommissioned(commissioning)
  );
}

export function validateEvidence(ev, journey, range, nowMs) {
  const r = [];
  if (!ev || typeof ev !== 'object') return ['evidence missing'];
  if (ev.schema !== EVIDENCE_SCHEMA) r.push('wrong evidence schema');
  if (ev.journey !== journey) r.push(`evidence is for journey ${ev.journey}`);
  if (
    !SHA.test(ev.candidateSha ?? '') ||
    ev.candidateSha !== range.candidateSha
  )
    r.push('evidence is not for the exact candidate SHA');
  if (ev.deploymentSha !== undefined && ev.deploymentSha !== range.candidateSha)
    r.push('evidence deployment is not the candidate SHA');
  if (!EXECUTING_SOURCES.has(ev.source))
    r.push(
      `source ${ev.source} did not execute the journey (dispatch/placeholder)`
    );
  if (ev.conclusion !== 'success') r.push('run conclusion is not success');
  if (!ev.runId || !ev.runUrl) r.push('missing run id/url');
  const t = ev.tests ?? {};
  if (!Number.isInteger(t.total) || t.total < 1) r.push('no tests executed');
  if (t.skipped !== 0) r.push('journey has skipped tests');
  if (t.failed !== 0) r.push('journey has failed tests');
  if (t.passed !== t.total) r.push('not every journey test passed');
  const providers = Array.isArray(ev.providers) ? ev.providers : [];
  if (providers.length === 0) r.push('no provider mode recorded');
  if (ev.mocked === true || providers.some(p => p.mode === 'mock'))
    r.push('journey used mocked providers');
  if (
    journey === 'billing' &&
    !providers.some(p => p.name === 'stripe' && p.mode === 'test')
  )
    r.push('billing journey did not run against real Stripe test mode');
  if (
    journey === 'auth' &&
    !providers.some(p => p.name === 'auth' && p.mode === 'real')
  )
    r.push('auth journey did not run against the real auth provider');
  const expired = (ev.quarantinedExclusions ?? []).filter(q => {
    const ms = Date.parse(q.expiresAt);
    return Number.isNaN(ms) || ms < nowMs;
  });
  if (expired.length)
    r.push('journey excluded tests via an expired quarantine');
  const done = Date.parse(ev.completedAt);
  if (Number.isNaN(done)) r.push('missing completion time');
  else if (done > nowMs + CLOCK_SKEW_MS)
    r.push('evidence completed in the future');
  return r;
}

export function validateOverride(override, candidateSha, nowMs) {
  const r = [];
  if (!override || override.schema !== OVERRIDE_SCHEMA)
    return ['not an override receipt'];
  if (override.candidateSha !== candidateSha)
    r.push('override is for a different SHA');
  const approver = String(override.approver ?? '').trim();
  if (!approver || AUTOMATION_APPROVER.test(approver))
    r.push('override needs a named human approver');
  if (String(override.reason ?? '').trim().length < 20)
    r.push('override needs a reason (20+ chars)');
  if (override.automatic === true || override.mode !== 'manual')
    r.push('override must be manual');
  const exp = Date.parse(override.expiresAt);
  if (Number.isNaN(exp) || exp < nowMs) r.push('override expired');
  // OVERRIDE_TTL_MS (createRecoveryOverride) is the documented lifetime: a
  // receipt is valid for one hour from creation, whatever a hand-written one
  // claims. It cannot be created in the future either.
  const created = Date.parse(override.createdAt);
  if (Number.isNaN(created)) r.push('override needs a creation time');
  else {
    if (created > nowMs + CLOCK_SKEW_MS)
      r.push('override created in the future');
    if (!Number.isNaN(exp) && exp - created > OVERRIDE_TTL_MS)
      r.push('override lifetime exceeds the 1 hour limit');
  }
  return r;
}

/**
 * Build the audited receipt for a manual recovery override.
 * @param {{candidateSha: string, approver: string, reason: string,
 *   issueRef?: string, now?: Date}} options
 */
export function createRecoveryOverride({
  candidateSha,
  approver,
  reason,
  issueRef,
  now = new Date(),
}) {
  const receipt = {
    schema: OVERRIDE_SCHEMA,
    mode: 'manual',
    automatic: false,
    candidateSha,
    approver,
    reason,
    issueRef: issueRef ?? null,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + OVERRIDE_TTL_MS).toISOString(),
  };
  const problems = validateOverride(receipt, candidateSha, now.getTime());
  if (problems.length)
    throw new Error(`invalid recovery override: ${problems.join('; ')}`);
  return receipt;
}

/**
 * @returns {{schema, decision: 'pass'|'blocked'|'override'|'uncommissioned', required: boolean,
 *   reasons: string[], perJourney: Record<string,string[]>, candidateSha, override?}}
 */
export function evaluatePromotion({
  range,
  evidence = [],
  unreadableEvidence = 0,
  now = new Date(),
  override = null,
  commissioning = undefined,
}) {
  const nowMs = now.getTime();
  const candidateSha = range?.candidateSha ?? null;
  const base = {
    schema: GATE_SCHEMA,
    policyVersion: JOURNEY_POLICY_VERSION,
    candidateSha,
    evaluatedAt: now.toISOString(),
    ...(commissioning === undefined
      ? {}
      : { qualificationState: commissioning?.state ?? 'invalid' }),
  };
  const policyProblem =
    commissioning === undefined ? null : commissioningProblem(commissioning);
  if (policyProblem)
    return {
      ...base,
      decision: 'blocked',
      required: true,
      reasons: [`commissioning: ${policyProblem}`],
      perJourney: {},
    };
  // Report-only qualification never waives exact release identity.
  if (
    qualificationIsUncommissioned(commissioning) &&
    (range?.schema !== 'jovie.release-range-risk/v1' ||
      !SHA.test(String(candidateSha)) ||
      !SHA.test(String(range?.baseDeployedSha ?? '')))
  )
    return {
      ...base,
      decision: 'blocked',
      required: true,
      reasons: [
        'release range is not bound to an exact deployed and candidate SHA',
      ],
      perJourney: {},
    };
  if (!journeysRequired(range)) {
    return {
      ...base,
      decision: 'pass',
      required: false,
      reasons: [],
      perJourney: {},
    };
  }
  /** @type {Record<string, string[]>} */
  const perJourney = {};
  for (const journey of REQUIRED_JOURNEYS) {
    const candidates = evidence.filter(e => e?.journey === journey);
    if (candidates.length === 0) {
      perJourney[journey] = ['no evidence'];
      continue;
    }
    // Only executed, exact-candidate observations can supersede an execution.
    // Artifact download order is not chronology. A failed rerun must invalidate
    // an earlier green; a later successful recovery can certify it again.
    const executions = candidates.filter(
      e => e.candidateSha === candidateSha && EXECUTING_SOURCES.has(e.source)
    );
    if (executions.some(e => !Number.isFinite(Date.parse(e.completedAt)))) {
      perJourney[journey] = ['executed evidence has unknown completion time'];
      continue;
    }
    const latest = Math.max(...executions.map(e => Date.parse(e.completedAt)));
    const current = executions.length
      ? executions.filter(e => Date.parse(e.completedAt) === latest)
      : candidates;
    const results = current.map(e =>
      validateEvidence(e, journey, range ?? {}, nowMs)
    );
    // Equal timestamps have no trustworthy ordering: every tied execution
    // must agree. A green record cannot erase a contradictory failure.
    perJourney[journey] = [...new Set(results.flat())];
  }
  const reasons = Object.entries(perJourney).flatMap(([j, rs]) =>
    rs.map(x => `${j}: ${x}`)
  );
  if (unreadableEvidence > 0)
    reasons.push(
      `unreadable journey evidence artifacts: ${unreadableEvidence}`
    );
  if (reasons.length === 0)
    return { ...base, decision: 'pass', required: true, reasons, perJourney };
  if (qualificationIsUncommissioned(commissioning))
    return {
      ...base,
      decision: 'uncommissioned',
      required: false,
      reasons,
      perJourney,
    };
  if (override && unreadableEvidence === 0) {
    const problems = validateOverride(override, candidateSha, nowMs);
    if (problems.length === 0) {
      return {
        ...base,
        decision: 'override',
        required: true,
        reasons,
        perJourney,
        override,
      };
    }
    return {
      ...base,
      decision: 'blocked',
      required: true,
      reasons: [...reasons, ...problems.map(p => `override: ${p}`)],
      perJourney,
    };
  }
  return { ...base, decision: 'blocked', required: true, reasons, perJourney };
}
