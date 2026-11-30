import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  fleetIssueIdentifier,
  writeFleetIssue,
  writeLaneEnabled,
} from './aeon-write-lane.mjs';

const task = {
  id: 'fleet-123',
  poster: 'summer',
  assignee: 'aeon',
  type: 'task',
  caps: ['code'],
  title: 'Fix the test fixture (Aeon)',
  body: 'https://linear.app/jovie/issue/JOV-123/fix-the-fixture',
};
const issue = {
  id: 'issue-uuid',
  identifier: 'JOV-123',
  title: task.title,
  url: task.body,
  state: { type: 'unstarted' },
  description: 'Update the fixture with the new display label.',
  labels: { nodes: [{ name: 'fleet' }] },
};

function fixture(t, { fail, liveIssue = issue, commentFails = false } = {}) {
  const state = mkdtempSync(join(tmpdir(), 'aeon-write-test-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const head = 'fixture-head';
  const base = 'fixture-base';
  let committed = false;
  let commented = false;
  const calls = [];
  const options = {
    repo: '/fixture/repo',
    state,
    codex: '/fixture/codex',
    linearKey: 'linear-fixture-key',
    persist: (path, value) => writeFileSync(path, JSON.stringify(value)),
    request: async (_repo, _key, query, variables) => {
      if (query.startsWith('mutation')) {
        calls.push(['comment', variables.body]);
        assert.match(variables.body, /^\[Aeon → Elsa\]/);
        if (commentFails) {
          commentFails = false;
          throw new Error('temporarily unavailable');
        }
        commented = true;
        return { commentCreate: { success: true } };
      }
      if (query.includes('comments('))
        return {
          issue: { comments: { nodes: commented ? [{ id: 'existing' }] : [] } },
        };
      return { issue: liveIssue };
    },
    execute: async (binary, args, config) => {
      calls.push([binary, ...args]);
      assert.equal(config.env.LINEAR_API_KEY, undefined);
      assert.equal(config.env.MESH_HUB_TOKEN_AEON, undefined);
      if (binary === '/fixture/codex') {
        assert.equal(config.cwd, join(state, 'worktrees', 'jov-123'));
        assert.ok(config.input.endsWith(issue.description));
        assert.ok(args.includes('workspace-write'));
      }
      if (binary === 'node' && args[3] === 'api') return 'true';
      if (binary === 'node' && args[3] === 'pr')
        return JSON.stringify({
          url: 'https://github.com/JovieInc/Jovie/pull/123',
          headRefOid: head,
          state: 'OPEN',
        });
      if (args[0] === 'remote') return 'https://github.com/JovieInc/Jovie.git';
      if (args[0] === 'rev-parse') return committed ? head : base;
      if (args[0] === 'branch') return 'aeon/jov-123';
      if (args[0] === 'commit') committed = true;
      if (args.includes('--name-only')) return 'src/fixture.ts';
      if (args[0] === fail) throw new Error('sensitive diagnostic');
      return '';
    },
  };
  return { calls, options };
}

test('only an assigned Summer coding task can become an Aeon write', () => {
  assert.equal(fleetIssueIdentifier(task), 'JOV-123');
  assert.equal(
    fleetIssueIdentifier({ ...task, id: 'jov-123', body: '' }),
    'JOV-123'
  );
  assert.equal(fleetIssueIdentifier({ ...task, assignee: null }), null);
  assert.equal(fleetIssueIdentifier({ ...task, poster: 'claude' }), null);
  assert.equal(
    fleetIssueIdentifier({ ...task, title: 'JOV-234 Duplicate (Aeon)' }),
    null
  );
  assert.equal(
    writeLaneEnabled({ kind: 'aeon', executor: 'codex', repo: '/jovie' }),
    true
  );
  assert.equal(
    writeLaneEnabled({
      kind: 'aeon',
      executor: 'codex',
      repo: '/jovie',
      sshHost: 'office',
    }),
    false
  );
});

test('validates, checks and publishes once despite a failed Linear receipt', async t => {
  const { options, calls } = fixture(t, { commentFails: true });
  await assert.rejects(
    writeFleetIssue(task, options),
    /temporarily unavailable/
  );
  assert.deepEqual(await writeFleetIssue(task, options), {
    ok: true,
    result: 'https://github.com/JovieInc/Jovie/pull/123',
  });
  await writeFleetIssue(task, options);
  assert.equal(calls.filter(command => command.includes('pr:open')).length, 1);
  assert.equal(calls.filter(command => command[0] === options.codex).length, 1);
  const stages = calls
    .filter(command => command[0] === 'pnpm')
    .map(command => command[1]);
  assert.deepEqual(stages, [
    'install',
    'preflight',
    'preflight:changed',
    'pr:open',
  ]);
  assert.match(
    readFileSync(join(options.state, 'jov-123.pr.md'), 'utf8'),
    /Closes https:\/\/linear\.app\/jovie\/issue\/JOV-123/
  );
});

test('never publishes after failed local checks', async t => {
  const { options, calls } = fixture(t, { fail: 'preflight' });
  assert.deepEqual(await writeFleetIssue(task, options), {
    ok: false,
    result: 'JOV-123 failed at local CI',
  });
  assert.equal(
    calls.some(command => command.includes('pr:open')),
    false
  );
  assert.equal(calls.at(-1)[0], 'comment');
});

test('requires the current issue to carry the fleet label', async t => {
  const { options, calls } = fixture(t, {
    liveIssue: { ...issue, labels: { nodes: [] } },
  });
  assert.deepEqual(await writeFleetIssue(task, options), {
    ok: false,
    result: 'JOV-123 failed at Linear fleet admission',
  });
  assert.deepEqual(calls, []);
});

test('holds an interrupted execution for reconciliation without rerunning', async t => {
  const { options, calls } = fixture(t);
  options.persist(join(options.state, 'jov-123.write.json'), {
    taskId: task.id,
    issueId: issue.id,
  });
  assert.deepEqual(await writeFleetIssue(task, options), {
    ok: false,
    result: 'JOV-123 failed at interrupted execution requires reconciliation',
  });
  assert.deepEqual(
    calls.map(call => call[0]),
    ['comment']
  );
});
