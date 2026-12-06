// ci-lane: script-contract-node group=gbrain-metrics
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  matchRecoveryStall,
  RECOVERY_ROUTE_ROWS,
} from '../governor-recovery-stalls.mjs';
import { classifyStall, inferStallClass } from '../no-unattended-red.mjs';
import {
  classifyAppServerObservation,
  planOfficialSymphonyRoute,
  settleOfficialSymphonyRoute,
} from '../symphony-routing.mjs';

const NOW = '2026-12-01T18:00:00.000Z';
const models = {
  'codex-luna': {
    model: 'gpt-5.6-luna',
    available: true,
    capabilities: ['mechanical'],
    costTier: 'economical',
    quality: 70,
  },
  'codex-terra': {
    model: 'gpt-5.6-terra',
    available: true,
    capabilities: ['mechanical'],
    costTier: 'standard',
    quality: 80,
  },
  'codex-sol': {
    model: 'gpt-5.6-sol',
    available: true,
    capabilities: ['mechanical'],
    costTier: 'premium',
    quality: 88,
  },
};

const issue = title => ({
  identifier: 'JOV-1',
  title,
  description: '',
  labels: { nodes: [] },
});

describe('governor recovery stalls', () => {
  it('maps Dec 1 avoidable-nudge signals to typed owners/actions', () => {
    assert.equal(RECOVERY_ROUTE_ROWS.length, 4);
    assert.equal(
      inferStallClass({ egressOverLimit: true, heavySetupFallback: true }),
      'ci-setup-cache-egress'
    );
    assert.equal(
      inferStallClass({ failure: 'egress-over-limit' }),
      'ci-setup-cache-egress'
    );
    assert.equal(
      inferStallClass({ aliasBuildMismatch: true }),
      'alias-build-mismatch'
    );
    assert.equal(
      inferStallClass({ modelUsageBlocked: true }),
      'model-usage-blocked'
    );
    assert.equal(
      inferStallClass({ authorizedAdmissionIdle: true }),
      'authorized-admission-idle'
    );
    assert.equal(
      classifyStall(
        {
          stallClass: 'ci-setup-cache-egress',
          proven: true,
          issue: 'JOV-16231',
        },
        { now: NOW }
      ).action,
      'dispatch-ci-setup-cache-owner'
    );
    assert.equal(
      classifyStall(
        {
          stallClass: 'authorized-admission-idle',
          proven: true,
          issue: 'JOV-14997',
        },
        { now: NOW }
      ).action,
      'prefer-authenticated-admission-path'
    );
    assert.equal(
      classifyStall(
        { stallClass: 'model-usage-blocked', proven: true },
        { now: NOW }
      ).mode,
      'collect-evidence'
    );
    assert.equal(matchRecoveryStall({}), null);
  });

  it('classifies Gemini usage-blocked without escalating Symphony tiers', () => {
    assert.deepEqual(
      classifyAppServerObservation({
        exitCode: 1,
        output: 'gemini-2.5-pro usage-blocked for this account',
      }),
      { kind: 'usage_blocked' }
    );
    const current = issue('Fix README typo');
    const first = planOfficialSymphonyRoute({
      issue: current,
      availableModels: models,
      now: 1_000,
    });
    const blocked = settleOfficialSymphonyRoute({
      state: first.state,
      issueState: 'In Progress',
      processOutcome: { kind: 'usage_blocked' },
      now: 2_000,
    });
    const cooled = planOfficialSymphonyRoute({
      issue: current,
      state: blocked.state,
      availableModels: models,
      now: 3_000,
    });
    assert.equal(cooled.status, 'blocked');
    assert.equal(cooled.reason, 'usage-blocked');
    assert.equal(cooled.state.attemptCount, 1);
    assert.equal(cooled.state.modelTier, 'economical');
  });
});
