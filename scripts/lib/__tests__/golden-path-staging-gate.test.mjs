// ci-lane: script-contract-vitest group=golden-path-staging-gate
import { describe, expect, it } from 'vitest';
import {
  auditComment,
  buildBypassAudit,
  decideGate,
  fetchLinearIssue,
  parseRepairTrailer,
  REPAIR_LABEL,
  repairTitle,
  WALK_SCHEMA,
} from '../golden-path-staging-gate.mjs';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

const walk = (state, extra = {}) => ({
  schema: WALK_SCHEMA,
  state,
  failingStep: '',
  expectedSha: SHA,
  observedSha: SHA,
  steps: [],
  ...extra,
});
const failedWalk = walk('failed', { failingStep: 'claim-checkout' });
const openIssue = (extra = {}) => ({
  id: 'uuid-1',
  identifier: 'JOV-16100',
  url: 'https://linear.app/jovie/issue/JOV-16100',
  state: { type: 'started', name: 'In Progress' },
  labels: [REPAIR_LABEL, 'remediation:golden-path-staging-walk'],
  ...extra,
});
const fixMessage =
  'fix(billing): restore webhook\n\nGolden-Path-Repair: JOV-16100';

describe('decideGate', () => {
  it('pass: the walk passed on exactly the candidate', () => {
    const result = decideGate({ sha: SHA, walk: walk('passed') });
    expect(result.decision).toBe('pass');
  });

  it('pass is not accepted when the walk observed another SHA', () => {
    const result = decideGate({
      sha: SHA,
      walk: walk('passed', { observedSha: OTHER }),
    });
    expect(result.decision).toBe('blocked');
    expect(result.reason).toBe('pass_not_bound_to_candidate');
  });

  it('fail without a trailer is blocked', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: 'feat: ship it\n\nNo trailer here',
    });
    expect(result).toMatchObject({
      decision: 'blocked',
      reason: 'no_trailer',
      failingStep: 'claim-checkout',
    });
  });

  it('fail with a valid trailer on an open labelled issue bypasses', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue(),
    });
    expect(result).toMatchObject({
      decision: 'bypass',
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
    });
  });

  it('fail with a trailer naming a closed issue is blocked', () => {
    for (const type of ['completed', 'canceled']) {
      const result = decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        repairIssue: openIssue({ state: { type, name: 'Done' } }),
      });
      expect(result).toMatchObject({
        decision: 'blocked',
        reason: 'issue_closed',
      });
    }
  });

  it('fail with a trailer naming an issue without the repair label is blocked', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue({ labels: ['bug'] }),
    });
    expect(result).toMatchObject({
      decision: 'blocked',
      reason: 'issue_wrong_label',
    });
  });

  it('superseded is neutral and never needs a trailer', () => {
    const result = decideGate({
      sha: SHA,
      walk: walk('superseded', { observedSha: OTHER }),
    });
    expect(result.decision).toBe('superseded');
  });

  it('a missing or unknown walk result never passes', () => {
    expect(decideGate({ sha: SHA, walk: null }).decision).toBe('blocked');
    expect(decideGate({ sha: SHA, walk: walk('weird') }).decision).toBe(
      'blocked'
    );
  });

  it('an unknown trailer issue or a Linear outage blocks', () => {
    expect(
      decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        repairIssue: null,
      }).reason
    ).toBe('issue_not_found');
    expect(
      decideGate({
        sha: SHA,
        walk: failedWalk,
        commitMessage: fixMessage,
        issueLookupFailed: true,
      }).reason
    ).toBe('issue_lookup_failed');
  });

  it('the issue returned must be the one the trailer names', () => {
    const result = decideGate({
      sha: SHA,
      walk: failedWalk,
      commitMessage: fixMessage,
      repairIssue: openIssue({ identifier: 'JOV-1' }),
    });
    expect(result.reason).toBe('issue_identifier_mismatch');
  });
});

describe('parseRepairTrailer', () => {
  it('reads the trailer block and tolerates a following Co-authored-by paragraph', () => {
    expect(
      parseRepairTrailer(
        'fix: x\n\nbody text\n\nGolden-Path-Repair: JOV-7\n\nCo-authored-by: A <a@example.com>'
      ).issue
    ).toBe('JOV-7');
  });

  it('ignores a trailer-looking line inside prose', () => {
    expect(
      parseRepairTrailer(
        'fix: x\n\nGolden-Path-Repair: JOV-7\nThis paragraph keeps going\n\nmore prose'
      ).issue
    ).toBeNull();
  });

  it('rejects malformed and conflicting trailers', () => {
    expect(parseRepairTrailer('fix\n\nGolden-Path-Repair: soon').reason).toBe(
      'malformed_trailer'
    );
    expect(
      parseRepairTrailer(
        'fix\n\nGolden-Path-Repair: JOV-1\nGolden-Path-Repair: JOV-2'
      ).reason
    ).toBe('conflicting_trailers');
    expect(parseRepairTrailer('Golden-Path-Repair: JOV-1').issue).toBeNull();
    expect(parseRepairTrailer(undefined).reason).toBe('no_trailer');
  });
});

describe('audit and repair issue helpers', () => {
  it('builds an audit record and comment naming the exact facts', () => {
    const audit = buildBypassAudit({
      sha: SHA,
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      actor: 'github-actions[bot]',
      commitAuthor: 'agent',
      now: new Date('2026-11-28T00:00:00Z'),
    });
    expect(audit).toMatchObject({
      sha: SHA,
      repairIssue: 'JOV-16100',
      failingStep: 'claim-checkout',
      actor: 'github-actions[bot]',
      commitAuthor: 'agent',
    });
    const comment = auditComment(audit);
    for (const fact of [SHA, 'JOV-16100', 'claim-checkout', 'actions/runs/1'])
      expect(comment).toContain(fact);
  });

  it('titles name the failing step and the SHA', () => {
    const title = repairTitle({ failingStep: 'claim-checkout', sha: SHA });
    expect(title).toContain('claim-checkout');
    expect(title).toContain(SHA.slice(0, 10));
    expect(title).toContain('golden-path-staging-walk');
  });
});

describe('fetchLinearIssue', () => {
  it('maps state and label names', async () => {
    const graphql = async () => ({
      ok: true,
      data: {
        issue: {
          id: 'u',
          identifier: 'JOV-1',
          url: 'https://linear.app/x',
          state: { type: 'started', name: 'In Progress' },
          labels: { nodes: [{ name: REPAIR_LABEL }] },
        },
      },
    });
    const result = await fetchLinearIssue({
      identifier: 'JOV-1',
      request: graphql,
      apiKey: 'k',
    });
    expect(result.issue.labels).toEqual([REPAIR_LABEL]);
  });

  it('treats an unknown identifier as not found and a transport error as an outage', async () => {
    const notFound = await fetchLinearIssue({
      identifier: 'JOV-9',
      apiKey: 'k',
      request: async () => ({
        ok: false,
        reason: 'golden_path_issue_lookup_graphql_error',
        body: [{ message: 'Entity not found: Issue' }],
      }),
    });
    expect(notFound).toEqual({ ok: true, issue: null });
    const outage = await fetchLinearIssue({
      identifier: 'JOV-9',
      apiKey: 'k',
      request: async () => ({
        ok: false,
        reason: 'golden_path_issue_lookup_transport',
      }),
    });
    expect(outage.ok).toBe(false);
  });
});
