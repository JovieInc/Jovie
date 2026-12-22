// Run: node --test ops/agent-policy/portable-hooks-failures.test.mjs
// Failure, deadline, shadow non-interference and telemetry behaviour of the
// jovie-agent-policy handler under fail-open and fail-closed clients.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  BENIGN_SHELL,
  clientArgs,
  clientOutcome,
  DENY_SHELL,
  PLUGIN,
  readLog,
  runClient,
  shell,
  spawnStalled,
  writePolicy,
} from './portable-client.mjs';

const FAILURE_INPUTS = {
  empty: { raw: '' },
  whitespace: { raw: ' \n ' },
  malformed: { raw: '{not json' },
  array: { raw: '[]' },
  'wrong event': {
    raw: JSON.stringify({
      ...shell('npm publish'),
      hook_event_name: 'PostToolUse',
    }),
  },
  'non-string session_id': {
    raw: JSON.stringify({ ...shell('npm publish'), session_id: 7 }),
  },
  'oversized input': { raw: `{"x":"${'a'.repeat(1024 * 1024 + 10)}"}` },
  'missing policy': { policy: join(tmpdir(), 'no-such-agent-policy.json') },
  'policy not JSON': { policy: writePolicy('{') },
  'policy bad regex': {
    policy: writePolicy(
      JSON.stringify({
        version: 1,
        rules: [{ id: 'x', profile: 'shell', segmentAny: ['('], reason: 'r' }],
      })
    ),
  },
  'unknown argument': { extra: ['--surprise', '1'] },
  'invalid deadline': { extra: ['--deadline-ms', '0'] },
};

test('shadow mode cannot block, deny or allow, even under a fail-closed client', () => {
  for (const [label, options] of Object.entries(FAILURE_INPUTS)) {
    const run = runClient(shell('npm publish'), { mode: 'shadow', ...options });
    assert.equal(run.status, 0, label);
    assert.equal(run.stdout, '', label);
    assert.equal(clientOutcome(run, 'closed'), 'no-opinion', label);
    assert.match(run.stderr, /jovie-agent-policy: error [a-z-]+/, label);
  }
  for (const command of [
    ...Object.values(DENY_SHELL).flat(),
    ...BENIGN_SHELL,
  ]) {
    const run = runClient(shell(command));
    assert.equal(clientOutcome(run, 'closed'), 'no-opinion', command);
  }
  const invalidMode = runClient(shell('npm publish'), { mode: 'Enforce' });
  assert.equal(
    clientOutcome(invalidMode, 'closed'),
    'no-opinion',
    'only exact enforce enforces'
  );
});

test('enforce-mode failures produce no decision; the client failure policy decides', () => {
  for (const [label, options] of Object.entries(FAILURE_INPUTS)) {
    const run = runClient(shell('npm publish'), {
      mode: 'enforce',
      ...options,
    });
    assert.equal(run.status, 1, label);
    assert.equal(run.stdout, '', label);
    assert.equal(clientOutcome(run, 'open'), 'fails-open', label);
    assert.equal(clientOutcome(run, 'closed'), 'blocks', label);
  }
});

test('a client that never closes stdin hits the handler deadline, not the client timeout', async () => {
  const shadow = await spawnStalled('shadow', ['--deadline-ms', '300']);
  assert.equal(shadow.status, 0);
  assert.equal(shadow.stdout, '');
  assert.equal(shadow.signal, null, 'handler exited on its own');
  assert.equal(readLog(shadow.pluginData)[0].error, 'stdin-deadline');

  const enforce = await spawnStalled('enforce', ['--deadline-ms', '300']);
  assert.equal(enforce.status, 1);
  assert.equal(enforce.stdout, '');

  const defaults = await spawnStalled('shadow');
  assert.equal(defaults.status, 0);
  assert.equal(defaults.signal, null, 'default deadline ends the handler');
});

test('limits outside the handler: missing node or a shorter client timeout is a failure', () => {
  const run = runClient(shell('npm publish'), {
    mode: 'shadow',
    path: mkdtempSync(join(tmpdir(), 'no-node-')),
  });
  assert.notEqual(run.status, 0, 'env cannot find node');
  assert.equal(clientOutcome(run, 'open'), 'fails-open');
  assert.equal(
    clientOutcome(run, 'closed'),
    'blocks',
    'a fail-closed client blocks even in shadow'
  );

  const { command, args, pluginData } = clientArgs({ mode: 'shadow' });
  const killed = spawnSync(command, args, {
    cwd: PLUGIN,
    env: { PATH: process.env.PATH, PLUGIN_DATA: pluginData },
    timeout: 1,
    killSignal: 'SIGKILL',
    encoding: 'utf8',
  });
  assert.ok(killed.signal || killed.error, 'client timeout kills the handler');
  assert.equal(
    clientOutcome({ ...killed, decision: null }, 'closed'),
    'blocks'
  );
});

const MARK = 'TOOLCONTENTMARK';

test('telemetry and stderr carry codes only, never tool content', () => {
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: `${MARK}-session`,
    cwd: `/w/${MARK}-cwd`,
    tool_use_id: `${MARK}-id`,
    tool_name: `${MARK}Tool`,
  };
  const events = [
    {
      ...event,
      tool_input: { cmd: `npm publish # ${MARK}` },
      tool_profile: {
        name: 'shell',
        input: { command: `npm publish # ${MARK}` },
      },
    },
    {
      ...event,
      tool_input: { cmd: `ls ${MARK}` },
      tool_profile: { name: 'shell', input: { command: `ls ${MARK}` } },
    },
    {
      ...event,
      tool_input: { p: MARK },
      tool_profile: {
        name: 'file.modify',
        input: { operations: [{ kind: 'write', path: `/w/${MARK}/.env` }] },
      },
    },
    {
      ...event,
      tool_input: { p: MARK },
      tool_profile: {
        name: 'file.read',
        input: { path: `/w/${MARK}/.env.local` },
      },
    },
    { ...event, tool_input: { p: MARK } },
    {
      ...event,
      tool_input: { p: MARK },
      tool_profile: { name: `${MARK}.profile`, input: { x: MARK } },
    },
    { ...event, hook_event_name: `${MARK}Event`, tool_input: {} },
  ];
  const raws = [`{"${MARK}": `, `["${MARK}"]`];
  const allowedKeys = new Set([
    'at',
    'session',
    'mode',
    'outcome',
    'profile',
    'rule',
    'error',
  ]);
  for (const mode of ['shadow', 'enforce']) {
    const dataDir = mkdtempSync(join(tmpdir(), 'plugin-telemetry-'));
    const runs = [
      ...events.map(e => runClient(e, { mode, dataDir })),
      ...raws.map(raw => runClient(null, { mode, raw, dataDir })),
    ];
    for (const run of runs)
      assert.ok(
        !run.stderr.includes(MARK),
        `${mode} stderr leaked: ${run.stderr}`
      );
    const text = readFileSync(join(dataDir, 'pre-tool-use.jsonl'), 'utf8');
    assert.ok(!text.includes(MARK), `${mode} telemetry leaked`);
    const entries = readLog(dataDir);
    assert.ok(entries.length >= 6, `${mode} entries ${entries.length}`);
    for (const entry of entries) {
      for (const key of Object.keys(entry))
        assert.ok(allowedKeys.has(key), `${mode} key ${key}`);
      if (entry.session) assert.match(entry.session, /^[0-9a-f]{12}$/);
    }
    assert.deepEqual(
      [...new Set(entries.map(e => e.outcome))].sort(),
      [
        'error',
        mode === 'enforce' ? 'deny' : 'would-deny',
        'unintercepted',
      ].sort()
    );
  }
});
