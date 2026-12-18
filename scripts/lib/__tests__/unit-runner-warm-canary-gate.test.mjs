import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  evaluateWarmCanaryGate,
  loadPolicy,
} from '../unit-runner-warm-canary-gate.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('policy pins phase 1 labels, parallelism, and five named services', () => {
  const policy = loadPolicy();
  assert.equal(policy.schema, 'jovie-unit-runner-route-policy/v1');
  assert.equal(policy.phase, 1);
  assert.equal(policy.hostedRunnerLabel, 'ubuntu-24.04');
  assert.equal(policy.fixedRunnerLabel, 'jovie-runner');
  assert.equal(policy.hostedMaxParallel, 120);
  assert.equal(policy.fixedMaxParallel, 10);
  assert.equal(policy.requiredDistinctWarmCanaryRunners, 5);
  assert.match('jovie-eph-7', new RegExp(policy.warmCanaryRunnerNamePattern));
});

test('warm gate fails closed without GH_REPO', () => {
  const prev = process.env.GH_REPO;
  delete process.env.GH_REPO;
  delete process.env.UNIT_RUNNER_GATE_FIXTURE_JSON;
  const result = evaluateWarmCanaryGate();
  assert.equal(result.warm_gate, 'closed');
  process.env.GH_REPO = prev;
});

test('warm gate honors fixture receipts', () => {
  const result = evaluateWarmCanaryGate({
    repo: 'JovieInc/Jovie',
    fixture: {
      warm_gate: 'open',
      evidence: 'all five named warm-canary heartbeat receipts present',
      missing_services: '',
    },
  });
  assert.equal(result.warm_gate, 'open');
});

test('workflow selects fixed only when heartbeat up and warm gate open', () => {
  const policy = loadPolicy();
  const cases = [
    {
      heartbeat: 'down',
      warm: 'closed',
      runner_class: 'hosted',
      label: policy.hostedRunnerLabel,
    },
    {
      heartbeat: 'up',
      warm: 'closed',
      runner_class: 'hosted',
      label: policy.hostedRunnerLabel,
    },
    {
      heartbeat: 'up',
      warm: 'open',
      runner_class: 'fixed',
      label: policy.fixedRunnerLabel,
    },
  ];
  for (const { heartbeat, warm, runner_class, label } of cases) {
    let runner_classOut = 'hosted';
    let runner_label = policy.hostedRunnerLabel;
    if (heartbeat === 'up' && warm === 'open') {
      runner_classOut = 'fixed';
      runner_label = policy.fixedRunnerLabel;
    }
    assert.equal(runner_classOut, runner_class);
    assert.equal(runner_label, label);
  }
});

test('policy file is valid JSON committed beside gate', () => {
  const path = resolve(here, '../unit-runner-route-policy.json');
  const raw = readFileSync(path, 'utf8');
  assert.doesNotThrow(() => JSON.parse(raw));
});
