import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  canonical,
  GEM_LINEAR_ADMISSION_CONTRACT,
  LEGACY_GOVERNOR_FENCE_SET_CONTRACT,
  requestSummerAssessment,
  summerAssessmentConfig,
  validJevTriageAssessment,
  validLegacyGovernorFenceSet,
  validWorkflowDrainObservation,
} from '../summer-triage-assessment-client.mjs';

const pair = generateKeyPairSync('ed25519');
const privateKey = pair.privateKey
  .export({ format: 'pem', type: 'pkcs8' })
  .toString();
const environment = {
  SUMMER_BOTTLENECK_ORIGIN: 'https://summer.example',
  SUMMER_BOTTLENECK_SYMPHONY_OUTCOME_SIGNING_PRIVATE_KEY: privateKey,
  SUMMER_BOTTLENECK_SYMPHONY_OUTCOME_SIGNING_KEY_ID: 'host-outcome',
};
const delivery = {
  issueId: '68b3e8de-588e-46ba-8209-84329d154627',
  identifier: 'JOV-6500',
  deliveryId: 'delivery-1234567890',
};

function governorFenceSet(
  identifier = delivery.identifier,
  issueId = delivery.issueId
) {
  const families = [
    ['agent-ready', 'summer-backlog-governor:agent-ready:'],
    ['unscoped', 'summer-backlog-governor:'],
    ['devin', 'summer-backlog-governor:devin:'],
  ].map(([family, prefix]) => {
    const key = createHash('sha256')
      .update(prefix + identifier)
      .digest('hex');
    return {
      family,
      status: 'fenced',
      idempotencyKey: key,
      dispatchPath: `summer-company/linear-transitions/${key}/dispatch.json`,
      authorizesTransition: false,
    };
  });
  return {
    status: 'fenced',
    contract: GEM_LINEAR_ADMISSION_CONTRACT,
    issueIdentifier: identifier,
    issueId,
    idempotencyKey: families[0].idempotencyKey,
    dispatchPath: families[0].dispatchPath,
    authorizesTransition: false,
    fenceSetContract: LEGACY_GOVERNOR_FENCE_SET_CONTRACT,
    families,
  };
}

test('only the exact ordered issue-bound three-family negative fence set is accepted', () => {
  const valid = governorFenceSet();
  assert.equal(
    validLegacyGovernorFenceSet(valid, delivery.identifier, delivery.issueId),
    true
  );
  const mutations = [
    fence => {
      delete fence.fenceSetContract;
      delete fence.families;
    },
    fence => {
      fence.fenceSetContract = 'old';
    },
    fence => {
      fence.families.pop();
    },
    fence => {
      fence.families.reverse();
    },
    fence => {
      fence.families[1] = structuredClone(fence.families[0]);
    },
    fence => {
      fence.families[1].family = 'other';
    },
    fence => {
      fence.families[1].idempotencyKey = 'a'.repeat(64);
    },
    fence => {
      fence.families[2].dispatchPath += '/extra';
    },
    fence => {
      fence.families[0].status = 'accepted';
    },
    fence => {
      fence.families[2].authorizesTransition = true;
    },
    fence => {
      fence.authorizesTransition = true;
    },
    fence => {
      fence.idempotencyKey = fence.families[1].idempotencyKey;
    },
    fence => {
      fence.dispatchPath = fence.families[1].dispatchPath;
    },
    fence => {
      fence.contract = 'old';
    },
    fence => {
      fence.issueIdentifier = 'JOV-6641';
    },
    fence => {
      fence.issueId = '00000000-0000-4000-8000-000000000001';
    },
    fence => {
      fence.families[2].authorizesDispatch = true;
    },
    fence => {
      fence.authorizesDispatch = true;
    },
    fence => {
      delete fence.families[1];
    },
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(valid);
    mutate(changed);
    assert.equal(
      validLegacyGovernorFenceSet(
        changed,
        delivery.identifier,
        delivery.issueId
      ),
      false
    );
  }
  for (const value of [null, {}, [], { ...valid, families: {} }])
    assert.equal(
      validLegacyGovernorFenceSet(value, delivery.identifier, delivery.issueId),
      false
    );
  assert.equal(
    validLegacyGovernorFenceSet(valid, undefined, delivery.issueId),
    false
  );
  assert.equal(
    validLegacyGovernorFenceSet(valid, delivery.identifier, 'not-a-uuid'),
    false
  );
});

test('retired Symphony triage assessment never fetches and names 410', async () => {
  let fetches = 0;
  const previous = globalThis.fetch;
  globalThis.fetch = async () => {
    fetches += 1;
    throw new Error('network-must-not-run');
  };
  try {
    await assert.rejects(requestSummerAssessment(delivery), /http-410/);
    await assert.rejects(
      requestSummerAssessment(delivery, {
        fetchImpl: async () => {
          fetches += 1;
          return Response.json({});
        },
      }),
      /http-410/
    );
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = previous;
  }
});

test('tracked sources do not name the retired Symphony triage-assessments route', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
  const needle = ['/summer/v1/symphony/', 'triage-assessments'].join('');
  for (const relative of [
    'scripts/backlog-orchestrator/summer-triage-assessment-client.mjs',
    'scripts/backlog-orchestrator/triage-event-assess.mjs',
    'scripts/backlog-orchestrator/triage-sweep-resilience.mjs',
    '.github/workflows/fleet-gate-refresh.yml',
  ]) {
    const text = readFileSync(join(root, relative), 'utf8');
    assert.equal(text.includes(needle), false, relative);
  }
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test('validates bounded Jev recommendations and rejects completion, invalid priorities and non-finite confidence', () => {
  const assessment = {
    schema: 'summer.jev-triage/v1',
    model: 'typesafe-ai/jev',
    status: 'decided',
    destination: 'Todo',
    priority: 2,
    category: 'bug',
    confidence: 0.98,
    reason: 'bounded repair',
    assessmentKey: 'key-1',
  };
  for (const destination of ['Todo', 'Backlog'])
    assert.equal(
      validJevTriageAssessment({ ...assessment, destination }),
      true
    );
  for (const status of ['ambiguous', 'unavailable'])
    assert.equal(
      validJevTriageAssessment({
        ...assessment,
        status,
        destination: null,
        priority: null,
      }),
      true
    );
  for (const invalid of [
    { destination: 'Done' },
    { priority: 0 },
    { priority: 5 },
    { confidence: NaN },
    { confidence: -1 },
    { confidence: 2 },
    { schema: 'other' },
    { model: 'other' },
    { category: '' },
    { reason: '' },
    { assessmentKey: '' },
    { status: 'unavailable' },
  ]) {
    assert.equal(
      validJevTriageAssessment({ ...assessment, ...invalid }),
      false
    );
  }
});

function worldObservation() {
  return {
    schema: 'summer.workflow-drain-observation/v1',
    api: 'eve0.47.7:world.runs.list:canonical-storage',
    observedAt: '2026-10-16T21:00:00.000Z',
    authorizesTransition: false,
    authorizesDispatch: false,
    genericWriterDrain: 'unverified',
    status: 'observed',
    complete: true,
    identity: {
      projectId: 'prj_LaVQva346cjp5XfrbAIIQUln7tPH',
      teamId: 'team_bpNDbti6srVLYPKdmQLu4UgT',
      environment: 'production',
      sourceRevision: 'a'.repeat(40),
      deploymentId: 'dpl_current',
      providerOwnerReadback: 'separate-required',
    },
    counts: {
      pending: 0,
      running: 0,
      currentDeployment: 0,
      oldDeployment: 0,
      unknownLineage: 0,
    },
    runs: [],
    pagination: {
      pendingPages: 1,
      runningPages: 1,
      complete: true,
      maxPagesPerStatus: 4,
      pageSize: 100,
    },
    retention: {
      status: 'not-reported',
      basis: 'pinned-canonical-current-nonterminal-storage-contract',
      scope: 'current-nonterminal-storage',
      historicalCoverage: 'not-claimed',
      windows: [],
    },
    holds: [],
  };
}

test('validates fresh canonical World storage observations while retaining separate generic writer authority', () => {
  const now = Date.parse('2026-10-16T21:00:01.000Z');
  const valid = worldObservation();
  assert.equal(validWorkflowDrainObservation(valid, now), true);
  for (const change of [
    { schema: 'analytics' },
    { api: 'analytics' },
    { authorizesTransition: true },
    { authorizesDispatch: true },
    { genericWriterDrain: 'verified' },
    { observedAt: 'invalid' },
    { observedAt: '2026-10-16T20:59:00.000Z' },
    { observedAt: '2026-10-16T21:01:00.000Z' },
    { status: 'unknown' },
    { complete: false },
    { holds: ['old-writer'] },
    { runs: [{}] },
    { identity: { ...valid.identity, projectId: 'other' } },
    { identity: { ...valid.identity, environment: 'preview' } },
    { identity: { ...valid.identity, sourceRevision: 'unknown' } },
    { identity: { ...valid.identity, deploymentId: null } },
    { counts: { ...valid.counts, oldDeployment: 1 } },
    { counts: { ...valid.counts, unknownLineage: 1 } },
    { counts: { ...valid.counts, pending: -1 } },
    { counts: { ...valid.counts, running: 1 } },
    { pagination: { ...valid.pagination, complete: false } },
    { pagination: { ...valid.pagination, pendingPages: 0 } },
    { retention: { ...valid.retention, status: 'truncated' } },
    { retention: { ...valid.retention, historicalCoverage: 'complete' } },
  ])
    assert.equal(
      validWorkflowDrainObservation({ ...valid, ...change }, now),
      false,
      JSON.stringify(change)
    );
  const held = { ...valid, status: 'held', complete: false };
  assert.equal(validWorkflowDrainObservation(held, now), true);
  assert.equal(
    validWorkflowDrainObservation({ ...held, complete: true }, now),
    false
  );
  const run = {
    runId: 'wrun_current',
    status: 'pending',
    deploymentId: 'dpl_current',
    workflowName: 'agent-turn',
    createdAt: valid.observedAt,
    updatedAt: valid.observedAt,
  };
  const running = {
    ...valid,
    runs: [run],
    counts: { ...valid.counts, pending: 1, currentDeployment: 1 },
  };
  assert.equal(validWorkflowDrainObservation(running, now), true);
  for (const change of [
    { runId: null },
    { deploymentId: 'dpl_old' },
    { status: 'completed' },
    { workflowName: '' },
    { createdAt: 'invalid' },
  ])
    assert.equal(
      validWorkflowDrainObservation(
        { ...running, runs: [{ ...run, ...change }] },
        now
      ),
      false
    );
  assert.equal(
    validWorkflowDrainObservation(
      {
        ...running,
        runs: [run, run],
        counts: { ...running.counts, pending: 2, currentDeployment: 2 },
      },
      now
    ),
    false
  );
});

test('rejects non-HTTPS destinations and wrong key types', () => {
  assert.throws(
    () =>
      summerAssessmentConfig({
        ...environment,
        SUMMER_BOTTLENECK_ORIGIN: 'http://summer.example',
      }),
    /origin-invalid/
  );
  assert.throws(
    () =>
      summerAssessmentConfig({
        ...environment,
        SUMMER_BOTTLENECK_ORIGIN: 'https://127.0.0.1',
      }),
    /origin-invalid/
  );
  assert.throws(
    () =>
      summerAssessmentConfig({
        ...environment,
        SUMMER_BOTTLENECK_SYMPHONY_OUTCOME_SIGNING_KEY_ID: 'x',
      }),
    /key-id-invalid/
  );
});
