import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { checkEvalFixture } from '../../agent-context/check-eval-fixture.test-support.mjs';
import {
  SCRIPT_CONTRACT_NODE_TESTS,
  SOURCE_GUARDS,
  STRUCTURAL_CI_CONTRACTS,
  selectSourceGuards,
} from '../../ci-fast-lanes.mjs';
import { structuralCommands } from '../../ci-structural-inventory-update.mjs';
import { buildControlTestCommands } from '../../run-affected-tests.mjs';
import { shardSourceGuards } from '../ci-source-guard-shard.mjs';

const selected = (event, paths) =>
  selectSourceGuards(event, paths).map(guard => guard.id);

it('requires a local Golden Path walk before queue admission only for sign-in surfaces', () => {
  const id = 'golden-path-local-auth';
  for (const path of [
    'lib/auth/better-auth.ts',
    'lib/synthetic/production-auth-otp.ts',
    'app/(auth)/signin/page.tsx',
    'app/api/auth/[...all]/route.ts',
    'app/api/onboarding/conversation/route.ts',
    'app/(public)/signup/page.tsx',
    'app/start/page.tsx',
    'lib/onboarding/session.ts',
  ]) {
    const files = [`apps/web/${path}`];
    expect(selected('pull_request', files), path).toContain(id);
    expect(selected('merge_group', files), path).not.toContain(id);
  }
  expect(
    selected('pull_request', ['apps/web/app/pricing/page.tsx', 'docs/auth.md'])
  ).not.toContain(id);
});
it('runs the structural runner and release-trigger contracts in source CI without path selection', () => {
  vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request');
  let commands;
  try {
    commands = buildControlTestCommands();
  } finally {
    vi.unstubAllEnvs();
  }
  const vitest = commands
    .filter(([runner]) => runner === 'pnpm')
    .flatMap(([, args]) => args);
  for (const file of STRUCTURAL_CI_CONTRACTS.vitest) {
    if (!file.endsWith('/ci-fast-workflow-contract.test.mjs')) {
      expect(vitest).toContain(file.replace(/^scripts\//u, ''));
    }
  }
  expect(
    commands
      .filter(([, args]) =>
        args.includes('scripts/run-workflow-contract-pack.mjs')
      )
      .map(([, args]) => args.at(-1))
      .sort()
  ).toEqual(['1', '2', '3', '4']);
  const structuralSource = readFileSync(
    new URL('../../ci-fast-lanes.mjs', import.meta.url),
    'utf8'
  );
  const releaseContract = structuralCommands(structuralSource).find(
    ({ command }) =>
      command.startsWith(
        'node --test scripts/ci-release-trigger-contract.test.mjs '
      )
  );
  const [runner, ...args] = releaseContract?.command.split(' ') ?? [];
  expect(commands).toContainEqual([runner, args]);
});

it.each(['merge_group', 'push', 'workflow_dispatch'])(
  'keeps the %s control pool no wider than the source pool for structural contracts',
  event => {
    const pool = eventName => {
      vi.stubEnv('GITHUB_EVENT_NAME', eventName);
      try {
        return buildControlTestCommands().flatMap(([, args]) => args);
      } finally {
        vi.unstubAllEnvs();
      }
    };
    const queued = pool(event);
    const source = pool('pull_request');
    for (const file of STRUCTURAL_CI_CONTRACTS.vitest) {
      const args = file.replace(/^scripts\//u, '');
      if (queued.includes(args) || queued.includes(file))
        expect(source).toContain(args);
    }
    // The Node group stays source-only: the queue's structural lane already owns it.
    expect(queued).not.toContain(
      'scripts/ci-release-trigger-contract.test.mjs'
    );
  }
);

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
