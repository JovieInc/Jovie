import { expect, it } from 'vitest';
import {
  SCRIPT_CONTRACT_NODE_TESTS,
  SOURCE_GUARDS,
  selectSourceGuards,
} from '../../ci-fast-lanes.mjs';

const selected = (event, paths) =>
  selectSourceGuards(event, paths).map(guard => guard.id);

it('runs native validation, compilation and regression tests on playbook-only changes', () => {
  const path = 'docs/playbooks/growth-presence-repair-offer.playbook.md';
  for (const event of ['pull_request', 'merge_group', 'push']) {
    expect(selected(event, [path])).toContain('playbook-authoring');
  }
  const guard = SOURCE_GUARDS.find(entry => entry.id === 'playbook-authoring');
  expect(guard.command).toContain('playbooks:validate');
  expect(guard.command).toContain('playbooks:compile');
  expect(guard.command).not.toContain('--register');
});

it.each([
  'scripts/installation-budget-sentinel.mjs',
  'scripts/installation-budget-sentinel.test.mjs',
  '.github/workflows/automation-liveness.yml',
])('runs budget sample coverage before queue admission for %s', path => {
  for (const event of ['pull_request', 'merge_group', 'push']) {
    expect(selected(event, [path])).toContain('automation-registry');
  }
  const guard = SOURCE_GUARDS.find(entry => entry.id === 'automation-registry');
  expect(guard.command).toContain(
    'scripts/installation-budget-sentinel.test.mjs'
  );
  expect(guard.command).toContain('--test-coverage-lines=95');
  expect(guard.command).toContain('--test-coverage-branches=90');
  expect(SCRIPT_CONTRACT_NODE_TESTS).toContain(
    'scripts/installation-budget-sentinel.test.mjs'
  );
});
