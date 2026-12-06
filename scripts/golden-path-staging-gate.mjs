#!/usr/bin/env node
// Pre-promotion Golden Path gate runner (see scripts/lib/golden-path-staging-gate.mjs).
//
// Reads the staging walk outcome from env, decides pass | superseded | bypass |
// blocked, keeps ONE deduped Linear repair issue honest (open/refresh on a
// failed walk, resolve on a passing walk, audit comment on a bypass), writes
// the decision record, and exits 1 only when the decision is `blocked`.
//
// api-budget: github-app-core 350/hr - one commit read per staging run, only when the walk failed
//
// Env: EXPECTED_SHA, WALK_STATE, WALK_FAILING_STEP, WALK_OBSERVED_SHA,
//      WALK_RUN_URL, GH_TOKEN, GITHUB_REPOSITORY, GITHUB_ACTOR,
//      LINEAR_API_KEY, GATE_OUT_DIR, GITHUB_OUTPUT
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runGh } from '../packages/api-client/gh.ts';
import {
  auditComment,
  buildBypassAudit,
  decideGate,
  fetchLinearIssue,
  GATE_SCHEMA,
  parseRepairTrailer,
  REPAIR_FINGERPRINT,
  REPAIR_LABEL,
  repairDescription,
  repairTitle,
  WALK_SCHEMA,
} from './lib/golden-path-staging-gate.mjs';
import {
  addLinearIssueComment,
  closeLinearIssueByFingerprint,
  ensureLinearLabel,
  linearGraphql,
  upsertLinearIssueByTitleFingerprint,
} from './lib/linear-issue-intake.mjs';
import { withLinearRetry } from './lib/linear-retry.mjs';

const env = process.env;
const sha = env.EXPECTED_SHA ?? '';
const runUrl = env.WALK_RUN_URL ?? '(run url unavailable)';
const apiKey = env.LINEAR_API_KEY ?? '';
const outDir = env.GATE_OUT_DIR || '.';

function annotate(level, message) {
  console.error(`::${level}::${message.replaceAll('\n', ' ')}`);
}

function output(values) {
  if (!env.GITHUB_OUTPUT) return;
  appendFileSync(
    env.GITHUB_OUTPUT,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${value ?? ''}`)
      .join('\n')}\n`
  );
}

async function commitFacts() {
  const result = await runGh([
    'api',
    `repos/${env.GITHUB_REPOSITORY}/commits/${sha}`,
  ]);
  if (result.code !== 0)
    throw new Error(`commit lookup failed (gh exit ${result.code})`);
  const body = JSON.parse(result.stdout);
  return {
    message: String(body.commit?.message ?? ''),
    author: body.author?.login ?? body.commit?.author?.name ?? 'unknown',
  };
}

const walk =
  env.WALK_STATE === 'passed' || env.WALK_STATE === 'superseded'
    ? {
        schema: WALK_SCHEMA,
        state: env.WALK_STATE,
        failingStep: '',
        expectedSha: sha,
        observedSha: env.WALK_OBSERVED_SHA ?? '',
      }
    : {
        schema: WALK_SCHEMA,
        state: 'failed',
        // No recorded outcome means the walk job itself broke before it could
        // report: that is a failed walk, never a pass.
        failingStep: env.WALK_FAILING_STEP || 'walk-job-infrastructure',
        expectedSha: sha,
        observedSha: env.WALK_OBSERVED_SHA ?? '',
      };

let commit = { message: '', author: 'unknown' };
let commitLookupFailed = false;
if (walk.state === 'failed') {
  try {
    commit = await commitFacts();
  } catch (error) {
    commitLookupFailed = true;
    annotate('error', `Could not read the candidate commit: ${error.message}`);
  }
}

// Resolve the trailer's issue only when a failed walk could use it.
let repairIssue = null;
let issueLookupFailed = false;
const trailer = parseRepairTrailer(commit.message);
if (walk.state === 'failed' && trailer.issue && !commitLookupFailed) {
  const looked = await withLinearRetry(
    () =>
      fetchLinearIssue({
        identifier: trailer.issue,
        request: linearGraphql,
        apiKey,
      }),
    { fingerprint: trailer.issue, op: 'issue lookup' }
  );
  if (looked.ok) repairIssue = looked.issue;
  else {
    issueLookupFailed = true;
    annotate(
      'error',
      `Linear lookup of ${trailer.issue} failed: ${looked.reason}`
    );
  }
}

let decision = decideGate({
  sha,
  walk,
  commitMessage: commitLookupFailed ? '' : commit.message,
  repairIssue,
  issueLookupFailed,
});

const record = {
  schema: GATE_SCHEMA,
  sha,
  walk,
  walkRunUrl: runUrl,
  actor: env.GITHUB_ACTOR ?? 'unknown',
  commitAuthor: commit.author,
  decidedAt: new Date().toISOString(),
};

try {
  if (decision.decision === 'pass') {
    // A passing walk resolves the repair issue. A failure to close is loud
    // but never blocks a release the walk just proved; the next pass retries.
    const closed = await withLinearRetry(
      () =>
        closeLinearIssueByFingerprint({
          fingerprint: REPAIR_FINGERPRINT,
          labelKey: REPAIR_FINGERPRINT,
          runId: env.GITHUB_RUN_ID,
          comment: `Golden Path walk passed on staging for \`${sha}\`: ${runUrl}`,
          apiKey,
        }),
      { fingerprint: REPAIR_FINGERPRINT, op: 'close' }
    );
    if (!closed.ok)
      annotate(
        'warning',
        `Could not resolve the ${REPAIR_FINGERPRINT} repair issue: ${closed.reason}`
      );
    record.repairIssueResolution = closed.ok ? closed.action : closed.reason;
  } else if (
    decision.decision === 'blocked' ||
    decision.decision === 'bypass'
  ) {
    // Open or refresh the single deduped repair issue.
    const label = await ensureLinearLabel({
      name: REPAIR_LABEL,
      apiKey,
      nodes: [],
      fetchImpl: fetch,
    });
    const filed = label.ok
      ? await withLinearRetry(
          () =>
            upsertLinearIssueByTitleFingerprint({
              fingerprint: REPAIR_FINGERPRINT,
              labelKey: REPAIR_FINGERPRINT,
              title: repairTitle({ failingStep: decision.failingStep, sha }),
              description: repairDescription({
                failingStep: decision.failingStep,
                sha,
                runUrl,
                reason: decision.reason,
              }),
              priority: 1,
              createStateName: 'Todo',
              createLabelIds: [label.id],
              keepLabelIds: [label.id],
              reopenTerminal: true,
              apiKey,
            }),
          { fingerprint: REPAIR_FINGERPRINT, op: 'upsert' }
        )
      : label;
    if (filed.ok) {
      record.repairIssue = filed.identifier;
      record.repairIssueUrl = filed.url;
    } else {
      annotate(
        'error',
        `Could not open or refresh the ${REPAIR_FINGERPRINT} repair issue: ${filed.reason}. This run stays red so the failure is not silent.`
      );
    }
  }

  if (decision.decision === 'bypass') {
    const audit = buildBypassAudit({
      sha,
      repairIssue: decision.repairIssue,
      failingStep: decision.failingStep,
      runUrl,
      actor: record.actor,
      commitAuthor: commit.author,
    });
    record.bypass = audit;
    const posted = await withLinearRetry(
      () =>
        addLinearIssueComment({
          issueId: repairIssue.id,
          body: auditComment(audit),
          apiKey,
        }),
      { fingerprint: decision.repairIssue, op: 'audit comment' }
    );
    if (!posted.ok) {
      // The audit trail is the control: no comment, no bypass.
      annotate(
        'error',
        `Bypass audit comment on ${decision.repairIssue} failed (${posted.reason}); refusing the bypass.`
      );
      decision = {
        ...decision,
        decision: 'blocked',
        reason: 'audit_comment_failed',
      };
      delete record.bypass;
    }
  }
} catch (error) {
  annotate('error', `Golden Path gate bookkeeping failed: ${error.message}`);
  if (decision.decision === 'bypass')
    decision = { ...decision, decision: 'blocked', reason: 'audit_failed' };
}

record.decision = decision.decision;
record.reason = decision.reason;
record.failingStep = decision.failingStep;
mkdirSync(outDir, { recursive: true });
const recordFile = join(outDir, 'golden-path-gate.json');
writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
output({
  decision: decision.decision,
  reason: decision.reason,
  failing_step: decision.failingStep,
  repair_issue: decision.repairIssue ?? record.repairIssue ?? '',
  record_file: recordFile,
});

const summary = `Golden Path gate for ${sha}: ${decision.decision} (${decision.reason})${
  decision.failingStep ? `, failing step ${decision.failingStep}` : ''
}`;
console.error(summary);
if (env.GITHUB_STEP_SUMMARY)
  appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${summary}\n`);
if (decision.decision === 'blocked') {
  annotate(
    'error',
    `Production promotion is blocked: the Golden Path walk did not pass on staging for ${sha} (${decision.failingStep}, ${decision.reason}).`
  );
  process.exit(1);
}
