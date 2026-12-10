import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  evaluateViolations,
  unfilteredWorkflowRunTriggers,
  workflowRunHasRefFilter,
} from './workflow-run-cascade-guard.mjs';

test('workflowRunHasRefFilter requires a non-empty branch filter', () => {
  assert.equal(workflowRunHasRefFilter({ workflows: ['CI'] }), false);
  assert.equal(workflowRunHasRefFilter({ branches: ['main'] }), true);
  assert.equal(workflowRunHasRefFilter({ branches: [] }), false);
  assert.equal(workflowRunHasRefFilter({ paths: ['src/**'] }), false);
  assert.equal(workflowRunHasRefFilter({ 'branches-ignore': ['main'] }), true);
});

test('unfilteredWorkflowRunTriggers detects missing filters', () => {
  const yaml = `name: X
on:
  workflow_run:
    workflows: [CI]
    types: [completed]
`;
  assert.deepEqual(unfilteredWorkflowRunTriggers(yaml), ['workflow_run']);
  const filtered = yaml.replace(
    'types: [completed]',
    'branches-ignore: [main]\n    types: [completed]'
  );
  assert.deepEqual(unfilteredWorkflowRunTriggers(filtered), []);
});

test('evaluateViolations fails when a diff adds an unscoped workflow_run', () => {
  const root = mkdtempSync(join(tmpdir(), 'workflow-run-guard-'));
  const rel = '.github/workflows/new-hop.yml';
  const abs = join(root, rel);
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(
    abs,
    `name: New hop
on:
  workflow_run:
    workflows: [CI]
    types: [completed]
`
  );
  const errors = evaluateViolations({
    added: new Map([[rel, ['  workflow_run:']]]),
    allowlist: [],
    registryIds: new Set(),
    root,
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /workflow_run listener lacks/);
});
