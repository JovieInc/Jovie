// Run: node --test ops/agent-policy/portable-hooks.test.mjs
// Policy contract of the jovie-agent-policy Agent Plugins 1.1 package.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import {
  abs,
  BENIGN_SHELL,
  DENY_SHELL,
  handlerFor,
  modify,
  PLUGIN,
  preToolUse,
  ROOT,
  read,
  readJson,
  runClient,
  SPEC,
  shell,
} from './portable-client.mjs';

test('plugin.json and hooks.json follow the closed 1.1.0 shapes', () => {
  const manifest = readJson('plugin.json');
  assert.equal(manifest.$schema, `${SPEC}plugin.schema.json`);
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  const allowed = new Set([
    '$schema',
    'name',
    'displayName',
    'version',
    'description',
    'author',
    'homepage',
    'repository',
    'license',
    'privacyPolicyUrl',
    'termsOfServiceUrl',
    'keywords',
    'extensions',
  ]);
  for (const key of Object.keys(manifest))
    assert.ok(allowed.has(key), `unknown manifest field ${key}`);

  const hooks = readJson('hooks.json');
  assert.deepEqual(Object.keys(hooks).sort(), ['$schema', 'hooks']);
  assert.equal(hooks.$schema, `${SPEC}hooks.schema.json`);
  const events = new Set([
    'SessionStart',
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'Stop',
  ]);
  for (const [event, handlers] of Object.entries(hooks.hooks)) {
    assert.ok(events.has(event), event);
    assert.ok(Array.isArray(handlers) && handlers.length > 0);
    for (const handler of handlers) {
      for (const key of Object.keys(handler))
        assert.ok(['command', 'args', 'extensions'].includes(key), key);
      assert.match(
        handler.command,
        /^\.\//,
        'bundled command must be plugin-relative'
      );
      assert.ok(!/\$\{/.test(handler.command), 'no placeholders in command');
      const target = realpathSync(resolve(PLUGIN, handler.command));
      assert.ok(
        target.startsWith(PLUGIN + sep),
        'command stays inside the plugin root'
      );
      accessSync(target, constants.X_OK);
      for (const arg of handler.args ?? []) assert.equal(typeof arg, 'string');
    }
  }
});

test('the pilot ships in shadow mode and only registers PreToolUse', () => {
  const hooks = readJson('hooks.json');
  assert.deepEqual(Object.keys(hooks.hooks), ['PreToolUse']);
  const { args } = handlerFor('PreToolUse');
  assert.equal(args[args.indexOf('--mode') + 1], 'shadow');
});

test('enforce mode denies each policy rule with a tagged reason', () => {
  for (const [rule, commands] of Object.entries(DENY_SHELL)) {
    for (const command of commands) {
      const { decision } = runClient(shell(command), { mode: 'enforce' });
      assert.ok(decision?.decision === 'deny', `${command} should be denied`);
      assert.match(
        decision.reason,
        new RegExp(`\\[jovie-agent-policy:${rule}\\]`),
        command
      );
    }
  }
});

test('enforce mode expresses no opinion on routine commands', () => {
  for (const command of BENIGN_SHELL) {
    assert.equal(
      runClient(shell(command), { mode: 'enforce' }).decision,
      null,
      command
    );
  }
});

test('file profiles deny secret files and pass ordinary files', () => {
  const denied = [
    modify([{ kind: 'write', path: abs('.env.local') }]),
    modify([{ kind: 'edit', path: abs('apps/web/.env') }]),
    modify([
      { kind: 'edit', path: abs('src/a.ts') },
      { kind: 'move', from: abs('src/a.ts'), to: abs('.env.production') },
    ]),
    read(abs('.env.local')),
    read('/home/dev/.ssh/id_ed25519'),
  ];
  for (const event of denied) {
    assert.equal(
      runClient(event, { mode: 'enforce' }).decision?.decision,
      'deny',
      JSON.stringify(event.tool_profile)
    );
  }
  const allowed = [
    modify([{ kind: 'write', path: abs('.env.example') }]),
    modify([{ kind: 'edit', path: abs('apps/web/lib/env.ts') }]),
    modify([{ kind: 'delete', path: abs('docs/environment.md') }]),
    read(abs('.env.example')),
    read('/home/dev/.ssh/id_ed25519.pub'),
    read(abs('apps/web/package.json')),
  ];
  for (const event of allowed) {
    assert.equal(
      runClient(event, { mode: 'enforce' }).decision,
      null,
      JSON.stringify(event.tool_profile)
    );
  }
});

test('shadow mode never outputs a decision and logs without command text', () => {
  const run = runClient(shell('git push --force origin main'));
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
  const log = readFileSync(join(run.pluginData, 'pre-tool-use.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(l => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.equal(log[0].outcome, 'would-deny');
  assert.equal(log[0].rule, 'protected-branch-push');
  assert.equal(log[0].mode, 'shadow');
  assert.ok(!JSON.stringify(log).includes('git push'));
  assert.ok(!JSON.stringify(log).includes('session-portable-test'));
});

test('unintercepted, unknown and uninspected profiles get no opinion', () => {
  const cases = [
    preToolUse('Bash', { command: 'git push origin main' }),
    preToolUse(
      'Computer',
      { action: 'click' },
      { name: 'computer.use', input: { command: 'npm publish' } }
    ),
    preToolUse(
      'mcp__github__merge',
      { admin: true },
      {
        name: 'mcp',
        input: {
          name: 'merge_pull_request',
          arguments: { command: 'npm publish' },
        },
      }
    ),
    preToolUse(
      'WebFetch',
      { url: 'https://example.com' },
      { name: 'web.fetch', input: { url: 'https://example.com' } }
    ),
    preToolUse(
      'WebSearch',
      { q: 'x' },
      { name: 'web.search', input: { queries: ['npm publish'] } }
    ),
  ];
  for (const event of cases) {
    const run = runClient(event, { mode: 'enforce' });
    assert.equal(run.status, 0);
    assert.equal(run.decision, null, event.tool_name);
  }
  const shadow = runClient(cases[0]);
  const entry = JSON.parse(
    readFileSync(join(shadow.pluginData, 'pre-tool-use.jsonl'), 'utf8')
  );
  assert.equal(entry.outcome, 'unintercepted');
});

test('an unwritable PLUGIN_DATA does not change the decision', () => {
  const run = runClient(shell('npm publish'), {
    mode: 'enforce',
    dataDir: '/proc/agent-policy-unwritable',
  });
  assert.equal(run.status, 0);
  assert.equal(run.decision?.decision, 'deny');
});

test('the handler has no code path that returns allow', () => {
  const source = readFileSync(join(PLUGIN, 'hooks/pre-tool-use.mjs'), 'utf8');
  assert.ok(!/decision:\s*['"]allow['"]/.test(source));
  for (const command of [
    ...BENIGN_SHELL,
    ...Object.values(DENY_SHELL).flat(),
  ]) {
    assert.notEqual(
      runClient(shell(command), { mode: 'enforce' }).decision?.decision,
      'allow',
      command
    );
  }
});

test('overlapping shell rules agree with the native Claude guard', () => {
  const native = command =>
    spawnSync('bash', [join(ROOT, '.claude/hooks/bash-safety-check.sh')], {
      input: JSON.stringify({
        hook_event_name: 'PreToolUse',
        tool_name: 'Bash',
        tool_input: { command },
      }),
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: mkdtempSync(join(tmpdir(), 'native-home-')),
        CLAUDE_PROJECT_DIR: ROOT,
      },
      encoding: 'utf8',
    }).status === 2;
  const portable = command =>
    runClient(shell(command), { mode: 'enforce' }).decision?.decision ===
    'deny';
  const shared = [
    ...DENY_SHELL['protected-branch-push'],
    ...DENY_SHELL['package-publish'],
    ...DENY_SHELL['destructive-rm'],
    'cat image > /dev/sda',
    'mkfs.ext4 /dev/sdb1',
    ...BENIGN_SHELL.filter(c => !c.startsWith('dd ')),
  ];
  for (const command of shared) {
    assert.equal(portable(command), native(command), command);
  }
});

test('no client configuration in this repository activates the pilot', () => {
  for (const config of [
    '.claude/settings.json',
    '.codex/hooks.json',
    '.codex/config.toml',
    '.cursor/hooks.json',
    '.windsurf/hooks.json',
    '.claude-plugin/marketplace.json',
  ]) {
    if (!existsSync(join(ROOT, config))) continue;
    assert.ok(
      !readFileSync(join(ROOT, config), 'utf8').includes('agent-policy'),
      config
    );
  }
});
