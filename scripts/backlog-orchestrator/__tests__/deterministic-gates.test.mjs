// biome-ignore-all format: Preserve legacy fixture formatting.
// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { validateOptimizationContract } from '../../invariants/optimization-contract.mjs';
import * as admissionGate from '../admission-gate.mjs';
import * as admitter from '../admitter.mjs';
import * as deterministicGates from '../deterministic-gates.mjs';
import * as planGate from '../plan-gate.mjs';
import { withPreLeaseReceipts } from './pre-lease.mjs';

const NOW = '2026-08-22T12:00:00.000Z';

function issue(overrides = {}) {
  return {
    id: 'issue-id',
    identifier: 'JOV-4305',
    title: 'Normalize one Sentry fingerprint',
    description: `## Problem
One deterministic alert fingerprint fans out.

## Proposed fix
Normalize the unstable token before sending the event.

## Optimization exception
- Class: non-product
- Justification: This control-plane alert normalization ships no user-facing page, link, asset, campaign, recommendation, or content variant.

## Value
- authority: founder-request
- decision-id: task-01a082d7-9630-7563-b733-de90db5170f0
- rationale: Make real shipping ownership and delay visible
- expected-benefit: Shorten time from approved work to proven production
- validation: One exact task has a complete source-to-production receipt chain
- basis: measured
- concurrency: 1
- demand-per-day: 4
- critical-path: implementation=3600000,review-and-ci=1800000
- bottleneck: single implementation slot
- simplification: reuse existing plan and delivery receipts
- owner: Summer

## Acceptance criteria
* Repeated events group into one issue.
* Focused normalizer tests pass.`,
    createdAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
    priority: 2,
    estimate: 2,
    state: { name: 'Backlog' },
    project: { name: 'Infra & CI/CD', slugId: '82c6fbd42405' },
    assignee: null,
    labels: {
      nodes: [
        { id: 'ready-id', name: 'ready-for-intake' },
        { id: 'testing-id', name: 'testing' },
      ],
    },
    children: { nodes: [] },
    comments: { nodes: [] },
    ...overrides,
  };
}

function plannedIssue(overrides = {}) {
  const seed = {};
  if (overrides.identifier !== undefined)
    seed.identifier = overrides.identifier;
  if (overrides.project !== undefined) seed.project = overrides.project;
  const base = withPreLeaseReceipts(issue(seed));
  const { evidence } = deterministicGates.buildDeterministicPlanEvidence(base);
  const receipt = planGate.buildPlanGateReceipt(base, evidence);
  return issue({
    ...overrides,
    labels: overrides.labels || {
      nodes: [
        ...base.labels.nodes,
        { id: 'plan-id', name: planGate.PLAN_APPROVED_LABEL },
      ],
    },
    comments: overrides.comments || {
      nodes: [...base.comments.nodes, { body: receipt }],
    },
  });
}

describe('deterministic no-model gates', () => {
  beforeEach(context => {
    // Use the existing pre-lease receipt date, independently of wall-clock time.
    assert.ok('mock' in context, 'fixture clock needs a test context');
    context.mock.timers.enable({ apis: ['Date'], now: new Date(NOW) });
  });

  it('builds complete bounded plan evidence only from an allowlisted issue', () => {
    const result = deterministicGates.buildDeterministicPlanEvidence(issue());
    assert.equal(result.reason, null);
    assert.equal(result.evidence.repo, 'JovieInc/Jovie');
    assert.equal(result.evidence.target.target_repo, 'JovieInc/Jovie');
    assert.equal(result.evidence.project, 'Infra & CI/CD');
    assert.equal(result.evidence.optimization.kind, 'exception');
    assert.equal(
      validateOptimizationContract(result.evidence.optimization),
      null
    );
    assert.deepEqual(result.evidence.acceptance, [
      'Repeated events group into one issue.',
      'Focused normalizer tests pass.',
    ]);
    assert.equal(
      planGate.validatePlanCandidate(issue(), result.evidence),
      null
    );
  });

  it('rejects an issue that omits both an optimization contract and an explicit exception', () => {
    const result = deterministicGates.buildDeterministicPlanEvidence(
      issue({
        description: `## Problem
A user-facing variant needs implementation.

## Proposed fix
Change the public page CTA.

## Value
- authority: founder-request
- decision-id: task-01a082d7-9630-7563-b733-de90db5170f0
- rationale: Make real shipping ownership and delay visible
- expected-benefit: Shorten time from approved work to proven production
- validation: One exact task has a complete source-to-production receipt chain
- basis: measured
- concurrency: 1
- demand-per-day: 4
- critical-path: implementation=3600000,review-and-ci=1800000
- bottleneck: single implementation slot
- simplification: reuse existing plan and delivery receipts
- owner: Summer

## Acceptance criteria
* The CTA renders.`,
      })
    );
    assert.equal(result.evidence, null);
    assert.equal(result.reason, 'optimization-contract-missing');
  });

  it('rejects an issue that omits value justification', () => {
    const result = deterministicGates.buildDeterministicPlanEvidence(
      issue({
        description: `## Problem
One deterministic alert fingerprint fans out.

## Proposed fix
Normalize the unstable token before sending the event.

## Optimization exception
- Class: non-product
- Justification: This control-plane alert normalization ships no user-facing page, link, asset, campaign, recommendation, or content variant.

## Acceptance criteria
* Repeated events group into one issue.`,
      })
    );
    assert.equal(result.evidence, null);
    assert.equal(result.reason, 'value-justification-section-missing');
  });

  it('accepts agent-ready as durable evidence without requiring more labels', () => {
    const candidate = issue({
      labels: { nodes: [{ id: 'agent-ready-id', name: 'agent-ready' }] },
    });
    assert.equal(
      deterministicGates.validateDeterministicPlanCandidate(candidate),
      null
    );
  });

  it('does not require a human readiness label for ordinary safe work', () => {
    const candidate = issue({
      labels: { nodes: [] },
    });
    assert.equal(
      deterministicGates.validateDeterministicPlanCandidate(candidate),
      null
    );
  });

  it('treats founder assignment as steering through plan and admission', () => {
    const assignee = { id: 'tim', name: 'Tim White' };
    const candidate = issue({ assignee });
    const plan = deterministicGates.buildDeterministicPlanEvidence(candidate);
    assert.equal(plan.reason, null);
    assert.equal(
      planGate.validatePlanCandidate(candidate, plan.evidence),
      null
    );
    assert.equal(
      admissionGate.validateAdmissionCandidate(plannedIssue({ assignee })),
      null
    );
  });

  it('routes LYB evidence to LogYourBody without requiring a Linear project', () => {
    const candidate = issue({
      identifier: 'LYB-12',
      project: null,
    });
    const result = deterministicGates.buildDeterministicPlanEvidence(candidate);
    assert.equal(result.reason, null);
    assert.equal(result.evidence.repo, 'JovieInc/LogYourBody');
    assert.equal(result.evidence.project, 'LYB');
    assert.equal(admitter.isConcreteJovieIssue(candidate), true);
    assert.equal(
      planGate.validatePlanCandidate(candidate, result.evidence),
      null
    );
    assert.equal(
      admissionGate.validateAdmissionCandidate(
        plannedIssue({
          identifier: 'LYB-12',
          project: null,
        })
      ),
      null
    );
  });

  it('accepts equivalent bold scope and acceptance sections used by LYB', () => {
    const candidate = issue({
      identifier: 'LYB-13',
      project: null,
      description: `**Problem** — The gesture uses the wrong denominator.

**Proposed fix** — Divide by the rendered track width and clamp the result.

**Optimization contract**
- Stable variant identity: body-measurement-slider:gesture:v2
- Exposure: analytics exposure when the editable measurement slider renders
- Outcome: analytics measurement edit completed without correction
- Attribution: analytics session plus stable variant identity
- Eligible context dimensions: platform; content-variant
- Hypothesis: Linear gesture mapping increases successful measurement edits without harming accuracy.
- Primary metric: durable-user-value: completed measurement edits per eligible exposure
- Guardrails: accuracy; trust; correction rate
- Privacy and consent: first-party consented interaction data only
- Optimizer owner: Symphony
- Cadence: weekly decision with writeback
- Decision writeback: model-experiment promotion receipt
- Rollback or control: restore the control gesture mapping

**Value**
- authority: founder-request
- decision-id: task-01a082d7-9630-7563-b733-de90db5170f0
- rationale: Make real shipping ownership and delay visible
- expected-benefit: Shorten time from approved work to proven production
- validation: One exact task has a complete source-to-production receipt chain
- basis: measured
- concurrency: 1
- demand-per-day: 4
- critical-path: implementation=3600000,review-and-ci=1800000
- bottleneck: single implementation slot
- simplification: reuse existing plan and delivery receipts
- owner: Summer

**Acceptance** — Drag positions map linearly from zero to one.`,
    });
    const result = deterministicGates.buildDeterministicPlanEvidence(candidate);
    assert.equal(result.reason, null);
    assert.match(result.evidence.scope, /rendered track width/);
    assert.deepEqual(result.evidence.acceptance, [
      'Drag positions map linearly from zero to one.',
    ]);
  });

  it('deliberate red: distinguishes safe fixture context from forbidden action requests', () => {
    const safe = issue({
      description: issue().description.replace(
        'Normalize the unstable token before sending the event.',
        `Exercise a synthetic staging fixture from the checkout context and inspect its artifact bundle at checkout SHA.
Review chat/payment/import risk cases from the iOS checkout/runner.
Do not access credentials, API keys, billing, or production data. Do not purchase anything.`
      ),
    });
    assert.equal(
      deterministicGates.validateDeterministicPlanCandidate(safe),
      null
    );

    for (const request of [
      'Rotate the production credential after the safe fixture passes.',
      'The plan says not to buy test data elsewhere. Charge the customer card.',
      'Keep the bundle local, then delete production user data.',
      'No production data is present, publish the result externally.',
      'Do not access credentials, and publish the result externally.',
      'Never read secrets, or deploy to production.',
      'Implement checkout flow.',
      'Billing integration.',
      'Database migration.',
    ]) {
      const unsafe = issue({
        description: issue().description.replace(
          'Normalize the unstable token before sending the event.',
          request
        ),
      });
      assert.equal(
        deterministicGates.validateDeterministicPlanCandidate(unsafe),
        'sensitive-or-external-work',
        request
      );
    }
  });

  it('fails closed on team routing, ownership, epic, sensitive, stale, and incomplete work', () => {
    const cases = [
      issue({ identifier: 'OPS-1' }),
      issue({ assignee: { id: 'other', name: 'Other Owner' } }),
      issue({ labels: { nodes: [{ name: 'type:epic' }] } }),
      issue({ labels: { nodes: [{ name: 'synthetic' }] } }),
      issue({ labels: { nodes: [{ name: 'workstream' }] } }),
      issue({ title: 'Rotate a production credential' }),
      issue({ createdAt: '2025-01-01T00:00:00.000Z' }),
      issue({ description: 'No structured acceptance section' }),
    ];
    for (const candidate of cases) {
      assert.notEqual(
        deterministicGates.validateDeterministicPlanCandidate(candidate, {
          now: NOW,
        }),
        null
      );
    }
  });

  it('ignores legacy human and taste labels while preserving machine holds', () => {
    for (const label of ['held', 'manual-incident', 'no-symphony']) {
      const candidate = issue({ labels: { nodes: [{ name: label }] } });
      assert.equal(
        deterministicGates.validateDeterministicPlanCandidate(candidate),
        'protected-policy'
      );
      assert.equal(
        admissionGate.validateAdmissionCandidate(
          plannedIssue({ labels: { nodes: [{ name: label }] } })
        ),
        'protected-policy'
      );
    }
    for (const label of [
      'needs-human',
      'human-review-required',
      'needs:taste',
      'needs-human-taste',
      'decision-required',
      'no-auto',
    ]) {
      const candidate = issue({ labels: { nodes: [{ name: label }] } });
      assert.equal(
        deterministicGates.validateDeterministicPlanCandidate(candidate),
        null
      );
      assert.equal(
        admissionGate.validateAdmissionCandidate(
          plannedIssue({ labels: { nodes: [{ name: label }] } })
        ),
        null
      );
    }
  });

  it('selects exactly one eligible issue deterministically', () => {
    const result = deterministicGates.selectDeterministicPlanCandidate(
      [
        issue({ identifier: 'JOV-4304', priority: 3 }),
        issue({ identifier: 'JOV-4305', priority: 2 }),
      ],
      { now: NOW }
    );
    assert.equal(result.selected.identifier, 'JOV-4305');
  });

  it('skips hash-bound issue-specific holds without selecting them', () => {
    const result = deterministicGates.selectDeterministicPlanCandidate(
      [
        issue({ identifier: 'JOV-4304', priority: 3 }),
        issue({ identifier: 'JOV-4305', priority: 2 }),
      ],
      {
        now: NOW,
        excludeIdentifiers: ['JOV-4305'],
      }
    );
    assert.equal(result.selected.identifier, 'JOV-4304');
    assert.equal(
      result.decisions.find(decision => decision.identifier === 'JOV-4305')
        .reason,
      'issue-specific-hold'
    );
  });

  it('materializes admission receipt and label with authoritative rereads', async () => {
    const original = plannedIssue();
    const receipt = admissionGate.buildAdmissionGateReceipt(original);
    const afterReceipt = plannedIssue({
      comments: {
        nodes: [...original.comments.nodes, { body: receipt }],
      },
    });
    const afterLabel = plannedIssue({
      labels: {
        nodes: [
          ...original.labels.nodes,
          { id: 'admission-id', name: 'admission-approved' },
        ],
      },
      comments: afterReceipt.comments,
    });
    const reads = [afterReceipt, afterLabel, afterLabel];
    const calls = { comments: 0, labels: 0, reads: 0 };
    const client = {
      async addComment() {
        calls.comments += 1;
        return { commentCreate: { success: true } };
      },
      async fetchIssue() {
        calls.reads += 1;
        return reads.shift();
      },
      async fetchTeamLabel() {
        return { id: 'admission-id', name: 'admission-approved' };
      },
      async setIssueLabels() {
        calls.labels += 1;
        return { issueUpdate: { success: true } };
      },
    };
    const result = await admissionGate.approveAdmission({
      issue: original,
      client,
      teamId: 'team-id',
    });
    assert.equal(result.status, 'approved');
    assert.deepEqual(calls, { comments: 1, labels: 1, reads: 3 });
  });

  it('counts an admitted intent from the receipt without the triple labels', () => {
    const base = plannedIssue();
    const gateReceipt = admissionGate.buildAdmissionGateReceipt(base);
    const admittedInState = state =>
      plannedIssue({
        state: { name: state },
        labels: { nodes: [] },
        comments: {
          nodes: [...base.comments.nodes, { body: gateReceipt }],
        },
      });
    const admitted = admittedInState('Todo');
    assert.deepEqual(deterministicGates.admissionIntentLoad([admitted]), {
      count: 1,
      identifiers: ['JOV-4305'],
    });
    assert.deepEqual(deterministicGates.ADMISSION_INTENT_STATES, [
      'Todo',
      'In Progress',
      'Rework',
      'Merging',
    ]);
    assert.deepEqual(
      deterministicGates.admissionIntentLoad([admittedInState('In Review')]),
      {
        count: 0,
        identifiers: [],
      }
    );
    assert.equal(
      deterministicGates.validateDeterministicPlanCandidate(admitted),
      'already-admitted'
    );
    assert.equal(
      deterministicGates.validateDeterministicPlanCandidate(
        issue({ labels: { nodes: [{ name: 'symphony' }] } })
      ),
      null
    );
  });
});
