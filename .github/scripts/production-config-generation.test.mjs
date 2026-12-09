import assert from 'node:assert/strict';
import { it } from 'node:test';
import { planProductionLaneRange } from '../../scripts/lib/production-lane-range.mjs';
import {
  assertConfigBoundary,
  assertRollbackGeneration,
  configAdmission,
  readConfigState,
} from './production-config-generation.mjs';
import { planBudgetContinuityAction } from './production-continuity.mjs';
import { classifyProductionMarkerEvidence } from './production-marker-state.mjs';

const old = 'v1796850240000';
const generation = 'v1796850600000';
const ready = { generation, mode: 'ready' };
const revoked = { generation, mode: 'revoked' };

it('deduplicates the verified tuple without letting another revision or SHA-only marker suppress it', () => {
  const sha = 'a'.repeat(40);
  const repo = 'test/repo';
  const prefix = `production-generation-verified-${sha}`;
  const attempt = {
    run_attempt: 1,
    head_sha: sha,
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
  };
  const marker = {
    artifact: {
      id: 1,
      name: `${prefix}-${generation}`,
      expired: false,
      workflowRunId: 10,
    },
    payload: {
      sha,
      configGeneration: generation,
      deploymentId: 'dpl_exact',
      controllerRun: '10',
      controllerAttempt: '1',
    },
    attemptRun: {
      ...attempt,
      id: 10,
      workflow_id: 20,
      event: 'workflow_dispatch',
      path: '.github/workflows/production-controller.yml',
      head_repository: { full_name: repo },
    },
    attemptJobs: [
      { ...attempt, id: 30, run_id: 10, name: 'Production Verified' },
    ],
  };
  const evidence = {
    sha,
    repo,
    controllerWorkflowId: 20,
    markers: [marker],
    recoveryArtifacts: [],
  };
  assert.equal(
    classifyProductionMarkerEvidence({
      ...evidence,
      configGeneration: generation,
    }).state,
    'verified'
  );
  assert.equal(
    classifyProductionMarkerEvidence({ ...evidence, configGeneration: old })
      .state,
    'manual'
  );
  assert.equal(
    classifyProductionMarkerEvidence({
      ...evidence,
      configGeneration: generation,
      markers: [{ ...marker, artifact: { ...marker.artifact, name: prefix } }],
    }).state,
    'manual'
  );
  assert.equal(
    classifyProductionMarkerEvidence({
      ...evidence,
      configGeneration: generation,
      markers: [],
    }).state,
    'none'
  );
});

it('uses trusted current metadata for every event; replay cannot restore an older revision', () => {
  for (const reason of ['rotation', 'rebuild']) {
    assert.equal(
      configAdmission(ready, { generation: old, reason }),
      'stale-request'
    );
    assert.equal(configAdmission(ready, { generation, reason }), 'eligible');
    assert.equal(
      configAdmission(ready, { generation: old, reason }),
      'stale-request'
    );
  }
  assert.equal(configAdmission(null), 'unknown-generation');
  assert.equal(
    configAdmission({ generation: 'unknown', mode: 'ready' }),
    'unknown-generation'
  );
  assert.equal(
    configAdmission(ready, { generation, reason: 'unknown' }),
    'invalid-request'
  );
  assert.throws(
    () => readConfigState('test/repo', () => '{"mode":"ready"}'),
    /metadata is unavailable or invalid/
  );
  assert.deepEqual(
    readConfigState('test/repo', (_cmd, args) => {
      assert.deepEqual(args.slice(5), [
        'api',
        'repos/test/repo/actions/variables/PRODUCTION_CONFIG_STATE',
        '--jq',
        '.value',
      ]);
      return JSON.stringify(ready);
    }),
    ready
  );
});

it('keeps SHA equality from suppressing a real build for a changed or unbound config generation', () => {
  const sha = 'a'.repeat(40);
  const range = {
    deployedSha: sha,
    currentSha: sha,
    cumulativeChangedPaths: [],
    commitsNewestFirst: [],
    configGeneration: generation,
  };
  for (const deployedConfigGeneration of [undefined, old, 'unknown']) {
    const plan = planProductionLaneRange({
      ...range,
      deployedConfigGeneration,
    });
    assert.equal(plan.runWeb, true);
    assert.equal(plan.requiresConfigBind, true);
    assert.deepEqual(plan.selectedLanes, []);
  }
  assert.equal(
    planProductionLaneRange({ ...range, deployedConfigGeneration: generation })
      .runWeb,
    false
  );
});

it('holds automation on emergency revocation and never falls back across generations', () => {
  assert.equal(configAdmission(revoked), 'emergency-forward-release-required');
  assert.equal(
    configAdmission(revoked, { generation, reason: 'rotation' }),
    'eligible'
  );
  assert.equal(
    configAdmission(revoked, { generation, reason: 'rebuild' }),
    'eligible'
  );
  assert.equal(
    configAdmission(
      { ...ready, mode: 'rotating' },
      { generation, reason: 'rotation' }
    ),
    'rotation-in-progress'
  );
  assert.throws(
    () => assertConfigBoundary(ready, old, 'rotation'),
    /generation changed or is held/
  );
  const deployment = metaGeneration => ({
    meta: { jovieConfigGeneration: metaGeneration },
  });
  assert.throws(
    () => assertRollbackGeneration(revoked, generation, deployment(generation)),
    /No compatible rollback generation/
  );
  for (const metaGeneration of [old, undefined]) {
    assert.throws(
      () =>
        assertRollbackGeneration(ready, generation, deployment(metaGeneration)),
      /No compatible rollback generation/
    );
  }
  assert.doesNotThrow(() =>
    assertRollbackGeneration(ready, generation, deployment(generation))
  );
  const continuity = planBudgetContinuityAction({
    configState: revoked,
    thresholdPercent: 100,
    currentSpendUsd: 10,
    budgetAmountUsd: 10,
    incidentKey: 'test-incident',
    productionAtRisk: true,
  });
  assert.equal(continuity.resumeAuthorized, false);
  assert.equal(continuity.reason, 'config-forward-release-required');
});
