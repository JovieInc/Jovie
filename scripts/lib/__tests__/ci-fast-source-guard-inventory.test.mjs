import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkEvalFixture } from '../../agent-context/check-eval-fixture.test-support.mjs';
import {
  SCRIPT_CONTRACT_NODE_TESTS,
  SOURCE_GUARDS,
  selectSourceGuards,
} from '../../ci-fast-lanes.mjs';
import { shardSourceGuards } from '../ci-source-guard-shard.mjs';

const selected = (event, paths) =>
  selectSourceGuards(event, paths).map(guard => guard.id);

it.each(['pull_request', 'merge_group', 'push'])(
  'runs profile conformance for adapters on %s',
  event => {
    expect(
      selected(event, ['apps/web/lib/connectors/new-social/profile.ts'])
    ).toContain('artist-profile-conformance');
  }
);

it('selects the Python routing contract on the PR head that first failed in the queue', () => {
  const id = 'runner-routing-python';
  const original = [
    '.github/scripts/ci/README.md',
    '.github/workflows/ci.yml',
    'scripts/lib/__tests__/ci-fast-merge-queue-compatibility.test.mjs',
  ];
  for (const paths of [
    original,
    ['.github/workflows/runner-heartbeat.yml'],
    ['scripts/lib/ci-harness.mjs'],
    ['.github/scripts/query-runner-heartbeat.sh'],
    ['scripts/tests/test_runner_routing.py'],
    null,
  ]) {
    const guards = selectSourceGuards('pull_request', paths);
    const scheduled = Array.from({ length: 8 }, (_, i) =>
      shardSourceGuards(guards, { index: i + 1, count: 8 })
    ).flat();
    expect(scheduled.filter(guard => guard.id === id)).toHaveLength(1);
  }
  expect(selected('pull_request', ['README.md'])).not.toContain(id);
  expect(selected('merge_group', original)).not.toContain(id);
  expect(selected('push', original)).not.toContain(id);
});

it('checks a Cursor-only change using the guard outside the candidate tree', ({
  onTestFinished,
}) => {
  const path = '.cursor/rules/auth.mdc';
  const id = 'agent-context';
  expect(selected('pull_request', ['apps/web/app/page.tsx'])).not.toContain(id);
  for (const input of [
    '.mcp.json',
    '.cursor/mcp.json',
    'docs/agents/workflow.md',
  ])
    expect(selected('pull_request', [input])).toContain(id);
  const guard = selectSourceGuards('pull_request', [path]).find(
    entry => entry.id === id
  );
  expect(guard).toBeDefined();
  expect(guard.prOnly).toBe(true);
  expect(
    readFileSync(
      new URL('../../agent-context/check.test.mjs', import.meta.url),
      'utf8'
    )
  ).toContain("from 'node:test'");

  const cwd = checkEvalFixture({ after: onTestFinished });
  mkdirSync(join(cwd, '.cursor/rules'), { recursive: true });
  const run = text => {
    writeFileSync(join(cwd, path), text);
    return spawnSync(guard.command, { cwd, encoding: 'utf8', shell: true });
  };
  const red = run('Use Better Auth; no Clerk imports.\n');
  expect(red.status).toBe(1);
  expect(red.stderr).toContain(`${path}:1: retired-mcp:clerk (Clerk)`);
  const green = run('Use only self-hosted Better Auth.\n');
  expect(green.status, green.stderr).toBe(0);
});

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
