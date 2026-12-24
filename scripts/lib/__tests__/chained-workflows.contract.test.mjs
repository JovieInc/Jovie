import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isChained } from '../../../.github/scripts/chained-workflows.mjs';

test('sees workflow_run in every trigger form, and nowhere else', () => {
  for (const yaml of [
    'on:\n  workflow_run:\n    workflows: [CI]\n',
    'on: workflow_run\n',
    'on: [push, workflow_run]\n',
    'on:\n  - workflow_run\n',
  ])
    assert.equal(isChained(yaml), true, yaml);
  for (const yaml of [
    'on: push\n# workflow_run: gone\n',
    "on: push\njobs:\n  a:\n    if: github.event_name == 'workflow_run'\n",
  ])
    assert.equal(isChained(yaml), false, yaml);
});
