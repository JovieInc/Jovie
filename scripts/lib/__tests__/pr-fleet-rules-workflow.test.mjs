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

test('PR Fleet Rules fails a PR that adds a new owned scheduler, dispatcher, queue, or controller', () => {
  const guard = workflow.split(
    '- name: Guard new owned schedulers, dispatchers, queues, and controllers'
  )[1];
  assert.ok(guard, 'owned orchestration growth guard step exists');
  const step = guard.split('- name:')[0];
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):/m);
  assert.match(step, /git rev-parse --verify 'HEAD\^1\^\{commit\}'/);
  assert.match(
    step,
    /TURBO_SCM_BASE="\$base" node scripts\/owned-orchestration-growth-guard\.mjs/
  );
  assert.match(
    step,
    /node --test scripts\/owned-orchestration-growth-guard\.contract\.test\.mjs/
  );
});
