import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  count,
  LIMITS,
  met,
  startsOn,
} from '../../../.github/scripts/chained-workflows.mjs';

test('sees workflow_run in every trigger form, and nowhere else', () => {
  for (const yaml of [
    'on:\n  workflow_run:\n    workflows: [CI]\n',
    'on: workflow_run\n',
    'on: [push, workflow_run]\n',
    'on:\n  - workflow_run\n',
  ])
    assert.equal(startsOn(yaml, 'workflow_run'), true, yaml);
  for (const yaml of [
    'on: push\n# workflow_run: gone\n',
    "on: push\njobs:\n  a:\n    if: github.event_name == 'workflow_run'\n",
  ])
    assert.equal(startsOn(yaml, 'workflow_run'), false, yaml);
});

test('an owned chain counts in the total but is not a helper', () => {
  const yaml = 'on:\n  workflow_run:\n    workflows: [CI]\n';
  const counts = count([
    { name: 'production-controller.yml', yaml },
    { name: 'sonarcloud.yml', yaml },
  ]);
  assert.deepEqual(counts, {
    chained: 2,
    helpers: ['sonarcloud.yml'],
    timers: 0,
  });
});

test('moving a chain onto a timer, or somewhere else, does not count', () => {
  const at = { ...LIMITS, helpers: Array(LIMITS.helpers).fill('a') };
  assert.equal(met(at), true);
  assert.equal(met({ ...at, timers: at.timers + 1 }), false);
  assert.equal(met({ ...at, chained: at.chained + 1 }), false);
  assert.equal(met({ ...at, helpers: [...at.helpers, 'b'] }), false);
});
