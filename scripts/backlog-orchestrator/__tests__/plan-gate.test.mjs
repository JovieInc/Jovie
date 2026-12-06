// biome-ignore-all format: Preserve legacy fixture formatting.
// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTROL_PLANE_OPTIMIZATION_EXCEPTION } from '../../invariants/optimization-contract.mjs';
import { withPreLeaseReceipts } from './pre-lease.mjs';

const planGate = await import('../plan-gate.mjs');

function issue(overrides = {}) {
  return {
    id: 'issue-id',
    identifier: 'JOV-900',
    title: 'Bounded fix',
    state: { name: 'Triage', type: 'triage' },
    assignee: null,
    labels: { nodes: [] },
    pullRequestUrl: null,
    comments: { nodes: [] },
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    verified: true,
    concrete: true,
    bounded: true,
    repo: 'JovieInc/Jovie',
    project: 'Jovie',
    owners: { implementation: 'Symphony', verification: 'Gem' },
    scope: 'Change one control-plane module and its focused tests',
    acceptance: ['The approved receipt is written exactly once'],
    test: [
      'node --test scripts/backlog-orchestrator/__tests__/plan-gate.test.mjs',
    ],
    rollback: 'Revert the plan-gate commit and remove the receipt comment',
    value: {
      authority: 'summer-priority',
      decisionId: 'summer-priority:JOV-900:2026-09-08',
      rationale: 'Remove an observed delivery-control bottleneck',
      expectedBenefit: 'Reduce admission-to-production lead time',
      validation: 'Verify one exact source-to-production receipt chain',
      sanity: {
        basis: 'assumption',
        concurrency: 1,
        demandPerDay: 2,
        criticalPath: [{ stage: 'source-to-ci', durationMs: 3_600_000 }],
        bottleneck: 'exact-head CI',
        simplification: 'remove duplicate approval labels',
        owner: 'Summer',
      },
    },
    optimization: CONTROL_PLANE_OPTIMIZATION_EXCEPTION,
    ...overrides,
  };
}

function client({ rereads = [], addCommentError = null } = {}) {
  const queue = [...rereads];
  const calls = { addComment: [], fetchIssue: 0, setIssueLabels: [] };
  return {
    calls,
    async addComment(id, body) {
      calls.addComment.push({ id, body });
      if (addCommentError) throw addCommentError;
      return { commentCreate: { success: true } };
    },
    async fetchIssue() {
      calls.fetchIssue += 1;
      return queue.shift();
    },
    async fetchTeamLabel() {
      return { id: 'plan-approved-id', name: 'plan-approved' };
    },
    async setIssueLabels(id, labelIds) {
      calls.setIssueLabels.push({ id, labelIds });
      return { issueUpdate: { success: true } };
    },
  };
}

describe('plan-gate/v1', () => {
  it('approves a verified concrete bounded issue and verifies the receipt by reread', async () => {
    const original = withPreLeaseReceipts(issue());
    const receipt = planGate.buildPlanGateReceipt(original, evidence());
    const afterReceipt = issue({
      comments: { nodes: [...original.comments.nodes, { body: receipt }] },
    });
    const afterLabel = issue({
      comments: afterReceipt.comments,
      labels: { nodes: [{ id: 'plan-approved-id', name: 'plan-approved' }] },
    });
    const fake = client({
      rereads: [afterReceipt, afterLabel, afterLabel],
    });

    const result = await planGate.approvePlan({
      issue: original,
      evidence: evidence(),
      client: fake,
    });

    assert.equal(result.status, 'approved');
    assert.equal(result.receipt, receipt);
    assert.match(receipt, /<!-- plan-gate\/v1 -->/);
    const value = JSON.parse(receipt.split('\n')[1]).evidence.value;
    assert.equal(value.sanity.expectedLeadTimeMs, 3_600_000);
    assert.equal(value.sanity.achievablePerDay, 24);
    assert.equal(fake.calls.addComment.length, 1);
    assert.equal(fake.calls.setIssueLabels.length, 1);
    assert.equal(fake.calls.fetchIssue, 3);
  });

  it('is an idempotent no-op for the same stable receipt', async () => {
    const original = withPreLeaseReceipts(issue());
    const receipt = planGate.buildPlanGateReceipt(original, evidence());
    const fake = client();
    const result = await planGate.approvePlan({
      issue: issue({
        comments: { nodes: [...original.comments.nodes, { body: receipt }] },
        labels: {
          nodes: [{ id: 'plan-approved-id', name: 'plan-approved' }],
        },
      }),
      evidence: evidence(),
      client: fake,
    });

    assert.equal(result.status, 'already-approved');
    assert.equal(result.receipt, receipt);
    assert.deepEqual(fake.calls.addComment, []);
    assert.deepEqual(fake.calls.setIssueLabels, []);
    assert.equal(fake.calls.fetchIssue, 0);
  });

  it('accepts founder assignment as steering rather than implementation ownership', () => {
    assert.equal(
      planGate.validatePlanCandidate(
        issue({ assignee: { id: 'tim', name: 'Tim White' } }),
        evidence()
      ),
      null
    );
    assert.equal(
      planGate.validatePlanCandidate(
        issue({ assignee: { id: 'another-owner', name: 'Another Owner' } }),
        evidence()
      ),
      'already-assigned'
    );
  });

  it('deliberate red: treats synthetic fixture and credential-boundary context as safe', () => {
    const candidate = issue({
      title: 'Exercise the LYB fixture checkout context',
      description: `## Scope
Use a synthetic local fixture and its generated artifact bundle to test checkout context.
Use the fixture without credentials, secrets, API keys, or production data.
Never read, rotate, print, or otherwise use those protected values.
Review chat/payment/import risk cases from the iOS checkout/runner at checkout SHA.

## Acceptance criteria
The staging-only fixture remains isolated and no purchase is made.`,
    });
    assert.equal(planGate.validatePlanCandidate(candidate, evidence()), null);
  });

  it('keeps explicit forbidden actions blocked despite safe prose elsewhere', () => {
    for (const description of [
      'Use a safe synthetic fixture. Then rotate the production API key.',
      'Never print passwords. Charge the customer card to complete checkout.',
      'Do not deploy the fixture. Publish the result externally.',
      'No production data is present, publish the result externally.',
      'Do not access credentials, and publish the result externally.',
      'Never read secrets, or deploy to production.',
      'Implement checkout flow.',
      'Billing integration.',
      'Database migration.',
    ]) {
      assert.notEqual(
        planGate.validatePlanCandidate(issue({ description }), evidence()),
        null,
        description
      );
    }
  });

  it('fails closed for invalid, protected, synthetic, ambiguous, closed, and active-PR candidates', async () => {
    const cases = [
      ['unverified', {}, { verified: false }],
      ['protected', { labels: { nodes: [{ name: 'hold' }] } }, {}],
      ['credential', { title: 'Rotate API credential' }, {}],
      ['synthetic', { labels: { nodes: [{ name: 'synthetic' }] } }, {}],
      ['bundle label', { labels: { nodes: [{ name: 'bundle' }] } }, {}],
      ['synthetic evidence', {}, { synthetic: true }],
      ['ambiguous', { state: { name: 'In Progress' } }, {}],
      ['closed', { state: { name: 'Done', type: 'completed' } }, {}],
      [
        'active PR',
        { pullRequestUrl: 'https://github.com/JovieInc/Jovie/pull/1' },
        {},
      ],
    ];

    for (const [rawName, overrides, evidenceOverrides] of cases) {
      const name = String(rawName);
      const fake = client();
      const result = await planGate.approvePlan({
        issue: issue(overrides),
        evidence: evidence(evidenceOverrides),
        client: fake,
      });
      assert.equal(result.status, 'rejected', name);
      assert.equal(fake.calls.addComment.length, 0, name);
    }
  });

  it('rejects incomplete evidence without mutating Linear', async () => {
    const fake = client();
    const result = await planGate.approvePlan({
      issue: issue(),
      evidence: evidence({ rollback: '' }),
      client: fake,
    });
    assert.equal(result.status, 'rejected');
    assert.match(result.reason, /rollback/);
    assert.equal(fake.calls.addComment.length, 0);
  });

  it('rejects unsupported rapid-delivery economics', () => {
    assert.equal(
      planGate.validatePlanCandidate(issue(),
        evidence({ value: { ...evidence().value, sanity: undefined } })),
      'operating-sanity-missing-or-invalid'
    );
  });

  it('rejects a missing optimization contract without mutating Linear', async () => {
    const fake = client();
    const result = await planGate.approvePlan({
      issue: withPreLeaseReceipts(issue()),
      evidence: evidence({ optimization: undefined }),
      client: fake,
    });
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason, 'optimization-contract-missing');
    assert.equal(fake.calls.addComment.length, 0);
  });

  it('rejects a forged or stale plan receipt', () => {
    const original = issue();
    const receipt = planGate
      .buildPlanGateReceipt(original, evidence())
      .replace(/"fingerprint":"[a-f0-9]+"/, '"fingerprint":"forged"');
    assert.equal(
      planGate.planGateReceipt(
        issue({ comments: { nodes: [{ body: receipt }] } })
      ),
      null
    );
  });

  it('propagates transport failure as a blocked operation', async () => {
    const fake = client({ addCommentError: new Error('network down') });
    await assert.rejects(
      planGate.approvePlan({
        issue: withPreLeaseReceipts(issue()),
        evidence: evidence(),
        client: fake,
      }),
      /network down/
    );
    assert.equal(fake.calls.fetchIssue, 0);
  });
});
