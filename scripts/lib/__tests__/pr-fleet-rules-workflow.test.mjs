import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(
  new URL('../../../.github/workflows/pr-fleet-rules.yml', import.meta.url),
  'utf8'
);

test('PR Fleet Rules runs its policy self-test only on events that can change the scripts', () => {
  const step = workflow.split('- name: Test fleet policy with coverage')[1];
  assert.ok(step, 'self-test step exists');
  const head = step.split('- name:')[0];
  assert.match(head, /\n\s+if: .*github\.event\.action/);
  assert.match(head, /opened/);
  assert.match(head, /synchronize/);
  assert.doesNotMatch(head.split('run:')[0], /labeled|edited/);
});

test('PR Fleet Rules still enforces the verdict on label and edit events', () => {
  const step = workflow.split(
    '- name: Enforce receipts, red-before-green and locked areas'
  )[1];
  assert.ok(step, 'verdict step exists');
  assert.doesNotMatch(step.split('run:')[0], /\n\s+if:/);
});

test('PR Fleet Rules checks new schedules and polling against the PR merge base', () => {
  const checkout = workflow.split('- uses: actions/checkout@')[1];
  assert.ok(checkout, 'checkout step exists');
  assert.match(checkout.split('- name:')[0], /fetch-depth: 2\b/);

  const guard = workflow.split(
    '- name: Guard new schedules and GitHub API polling'
  )[1];
  assert.ok(guard, 'schedule guard step exists');
  const step = guard.split('- name:')[0];
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):/m);
  assert.match(step, /git rev-parse --verify 'HEAD\^1\^\{commit\}'/);
  assert.match(
    step,
    /TURBO_SCM_BASE="\$base" node scripts\/schedule-trigger-guard\.mjs/
  );
});

test('owned orchestration growth guard is not in PR Fleet Rules (separate evidence workflow)', () => {
  assert.doesNotMatch(workflow, /owned-orchestration-growth-guard\.mjs/);
  const owned = readFileSync(
    new URL(
      '../../../.github/workflows/owned-orchestration-growth-evidence.yml',
      import.meta.url
    ),
    'utf8'
  );
  assert.match(owned, /owned-orchestration-growth-guard\.mjs/);
  assert.match(owned, /OWNED_ORCH_HEAD_REF/);
  assert.match(owned, /git fetch --no-tags --depth=250/);
  assert.match(owned, /scripts\/lanes\/cloud_lane_dispatch\.py/);
});
