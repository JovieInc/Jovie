// Run: node --test .claude/hooks/pretool-guards.test.mjs
// Regression tests for the Claude Code PreToolUse guards (JOV-6613). Each case
// feeds the guard the event Claude Code sends: JSON on stdin, absolute
// file_path values, no $TOOL_INPUT. Only exit status 2 blocks a tool call.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const HOOKS = join(ROOT, '.claude/hooks');
const HOME = mkdtempSync(join(tmpdir(), 'pretool-home-'));
const BASE_ENV = {
  PATH: process.env.PATH,
  HOME,
  CLAUDE_PROJECT_DIR: ROOT,
  HERMES_JOVIE_REPO: '',
};

function runGuard(script, toolName, toolInput, env = {}, raw) {
  const input =
    raw ??
    JSON.stringify({
      session_id: 'test-session',
      cwd: ROOT,
      hook_event_name: 'PreToolUse',
      tool_name: toolName,
      tool_input: toolInput,
    });
  return spawnSync('bash', [join(HOOKS, script)], {
    input,
    cwd: ROOT,
    env: { ...BASE_ENV, ...env },
    encoding: 'utf8',
  });
}

const bash = (command, env) =>
  runGuard('bash-safety-check.sh', 'Bash', { command }, env);
const abs = path => join(ROOT, path);
// Built from parts so the gate-weakening detector does not read fixtures as suppressions.
const SUPPRESS = ['biome', 'ignore'].join('-');

function assertBlocked(result, label, reason) {
  assert.equal(result.status, 2, `${label} should block: ${result.stderr}`);
  assert.match(result.stderr, reason ?? /BLOCKED/, label);
}

function assertAllowed(result, label) {
  assert.equal(result.status, 0, `${label} should pass: ${result.stderr}`);
}

test('bash-safety-check blocks destructive and protected-branch commands', () => {
  for (const command of [
    'git push --force origin main',
    'git push -f origin master',
    'git push origin main --force',
    'git push --force-with-lease origin main',
    'cd apps/web && git push origin +main',
    'git push origin main',
    'git push origin HEAD:main',
    'git push origin HEAD:refs/heads/main',
    'npm publish',
    'pnpm publish --access public',
    'rm -rf /',
    'rm -rf /*',
    'rm -fr ~',
    'rm -rf "$HOME"',
    'rm -rf .',
    'rm -rf ..',
    'echo ok; rm -rf ./',
    'cat image.iso > /dev/sda',
    'dd if=/dev/zero of=disk.img',
    'mkfs.ext4 /dev/sdb1',
    'sudo reboot',
    'shutdown -h now',
    'chmod -R 777 /srv',
    'chown -R nobody /srv',
  ]) {
    assertBlocked(bash(command), command);
  }
});

test('bash-safety-check allows everyday agent commands', () => {
  for (const command of [
    'pnpm test 2> /dev/null',
    'pnpm lint >/dev/null 2>&1',
    'rm -rf ./node_modules',
    'rm -rf apps/web/.next',
    'rm -rf /srv/cache/pretool-scratch',
    'rm -rf "$HOME/.cache/turbo"',
    'git push --force-with-lease origin feature/maintenance',
    'git push -u origin fix-main-nav',
    'git push origin my-branch',
    'git log --grep=reboot',
    'npm run publish-docs',
    'echo "do not run npm publish here" | wc -c',
    'pnpm --filter web exec vitest run',
    'git checkout -b feature/x',
  ]) {
    assertAllowed(bash(command), command);
  }
});

test('bash-safety-check blocks checkout in the primary shipper checkout only', () => {
  const primary = mkdtempSync(join(tmpdir(), 'pretool-primary-'));
  mkdirSync(join(primary, '.git'));
  const env = { HERMES_JOVIE_REPO: primary };
  assertBlocked(bash(`git -C ${primary} checkout main`, env), 'git -C primary');
  assertBlocked(bash(`cd ${primary} && git switch main`, env), 'cd primary');
  assertAllowed(bash('git checkout -b feature/x', env), 'worktree checkout');
});

test('file-protection-check blocks protected edits sent with absolute paths', () => {
  const migration = readdirSync(abs('apps/web/drizzle/migrations')).find(f =>
    f.endsWith('.sql')
  );
  const cases = [
    ['Edit', { file_path: abs(`apps/web/drizzle/migrations/${migration}`), old_string: 'a', new_string: 'b' }, /migration history is immutable/],
    ['Write', { file_path: abs('apps/web/middleware.ts'), content: 'export {}' }, /middleware\.ts/],
    ['Write', { file_path: abs('middleware.ts'), content: 'export {}' }, /middleware\.ts/],
    ['Edit', { file_path: abs('apps/web/lib/example.ts'), old_string: 'const a = 1;', new_string: `// ${SUPPRESS} lint/style: x\nconst a = 1;` }, /comments are not allowed/],
    ['MultiEdit', { file_path: abs('apps/web/lib/example.ts'), edits: [{ old_string: 'x', new_string: `// ${SUPPRESS} lint: y\nx` }] }, /comments are not allowed/],
    ['Write', { file_path: abs('apps/web/components/Nav.tsx'), content: "const href = '/app/dashboard/releases';" }, /route literal/],
    ['Write', { file_path: abs('apps/web/app/(marketing)/pricing/page.tsx'), content: 'export const revalidate = 60;' }, /revalidate = false/],
    ['Write', { file_path: abs('apps/web/app/(marketing)/pricing/page.tsx'), content: 'const h = headers();' }, /request-time data/],
    ['Write', { file_path: abs('apps/web/app/app/layout.tsx'), content: '<ToastProvider />' }, /Global UI singletons/],
  ];
  for (const [tool, input, reason] of cases) {
    assertBlocked(runGuard('file-protection-check.sh', tool, input), `${tool} ${input.file_path}`, reason);
  }
});

test('file-protection-check allows ordinary and append-only edits', () => {
  const cases = [
    ['Write', { file_path: abs('apps/web/drizzle/migrations/9999_new_feature.sql'), content: 'select 1;' }],
    ['Edit', { file_path: abs('apps/web/lib/example.ts'), old_string: 'a', new_string: 'b' }],
    ['Edit', { file_path: abs('apps/web/lib/example.ts'), old_string: `// ${SUPPRESS} lint: y\nconst a = 1;`, new_string: `// ${SUPPRESS} lint: y\nconst a = 2;` }],
    ['Write', { file_path: abs('apps/web/proxy.ts'), content: 'export {}' }],
    ['Write', { file_path: abs('apps/web/app/(marketing)/pricing/page.tsx'), content: 'export const revalidate = false;' }],
    ['Write', { file_path: abs('apps/web/app/layout.tsx'), content: '<ToastProvider />' }],
    ['Write', { file_path: abs('apps/web/components/Nav.test.tsx'), content: "'/app/dashboard/releases'" }],
    ['Write', { file_path: abs('node_modules/pkg/middleware.ts'), content: 'x' }],
    ['Write', { file_path: join(HOME, 'outside/middleware-notes.md'), content: 'biome' }],
  ];
  for (const [tool, input] of cases) {
    assertAllowed(runGuard('file-protection-check.sh', tool, input), `${tool} ${input.file_path}`);
  }
});

test('infra-guardrails-check blocks new cron routes and cron config edits', () => {
  assertBlocked(
    runGuard('infra-guardrails-check.sh', 'Write', { file_path: abs('apps/web/app/api/cron/pretool-new-job/route.ts'), content: 'export {}' }),
    'new cron route',
    /new cron job/
  );
  assertBlocked(
    runGuard('infra-guardrails-check.sh', 'Edit', { file_path: abs('vercel.json'), old_string: '{', new_string: '{ "crons": [] ' }),
    'vercel.json crons',
    /cron configuration/
  );
  const warn = runGuard('infra-guardrails-check.sh', 'Write', { file_path: abs('apps/web/lib/poll.ts'), content: 'setInterval(() => {}, 5);' });
  assertAllowed(warn, 'server timer warning');
  assert.match(warn.stderr, /WARNING: setInterval/);
  assertAllowed(
    runGuard('infra-guardrails-check.sh', 'Edit', { file_path: abs('vercel.json'), old_string: 'a', new_string: '"headers": []' }),
    'vercel.json non-cron'
  );
});

test('orchestrator-boundary-check blocks non-coding profiles only', () => {
  const input = { file_path: abs('apps/web/lib/example.ts'), content: 'x' };
  assertBlocked(
    runGuard('orchestrator-boundary-check.sh', 'Write', input, { JOVIE_AGENT_PROFILE: 'chief-of-staff' }),
    'chief edits product code',
    /Non-coding profile/
  );
  assertAllowed(runGuard('orchestrator-boundary-check.sh', 'Write', input, { JOVIE_AGENT_PROFILE: 'coder' }), 'coder');
  assertAllowed(runGuard('orchestrator-boundary-check.sh', 'Write', input), 'no profile');
  assertAllowed(
    runGuard('orchestrator-boundary-check.sh', 'Write', { file_path: abs('docs/plan.md'), content: 'x' }, { JOVIE_AGENT_PROFILE: 'chief' }),
    'chief edits docs'
  );
});

const GUARDS = [
  'bash-safety-check.sh',
  'file-protection-check.sh',
  'infra-guardrails-check.sh',
  'orchestrator-boundary-check.sh',
];

// Claude Code PreToolUse semantics (hooks reference): exit 2 blocks; exit 0
// with plain or empty stdout is no decision; any other exit, a timeout or a
// failure to launch is a non-blocking error and the call proceeds.
function claudeOutcome(result) {
  if (result.error?.code === 'ETIMEDOUT' || result.signal) return 'fails-open:timeout';
  if (result.status === 2) return 'blocks';
  if (result.status === 0) {
    assert.ok(!/permissionDecision|"decision"/.test(result.stdout), 'guards never emit a JSON decision');
    return 'no-decision';
  }
  return 'fails-open:error';
}

function pathWithout(excluded) {
  const bin = mkdtempSync(join(tmpdir(), 'pretool-bin-'));
  for (const dir of ['/usr/local/bin', '/usr/bin', '/bin', dirname(process.execPath)]) {
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (excluded.includes(name)) continue;
      try {
        symlinkSync(join(dir, name), join(bin, name));
      } catch {}
    }
  }
  return bin;
}

test('input failures are visible non-blocking errors, never silent passes', () => {
  const bashInputs = {
    empty: '',
    whitespace: '  \n',
    malformed: '{not json',
    array: '[1]',
    'no tool_input': JSON.stringify({ tool_name: 'Bash' }),
    'non-string command': JSON.stringify({ tool_name: 'Bash', tool_input: { command: 7 } }),
  };
  for (const [label, raw] of Object.entries(bashInputs)) {
    const result = runGuard('bash-safety-check.sh', '', null, {}, raw);
    assert.equal(claudeOutcome(result), 'fails-open:error', label);
    assert.equal(result.status, 1, label);
    assert.match(result.stderr, /hook input could not be parsed/, label);
  }
  for (const script of GUARDS.slice(1)) {
    for (const raw of ['', '{not json', JSON.stringify({ tool_name: 'Write', tool_input: {} })]) {
      const result = runGuard(script, '', null, {}, raw);
      assert.equal(claudeOutcome(result), 'fails-open:error', `${script} ${raw}`);
    }
  }
});

test('missing parsers and a missing helper library fail visibly', () => {
  const blocked = { command: 'git push --force origin main' };
  const noParsers = { PATH: pathWithout(['jq', 'node']) };
  const result = runGuard('bash-safety-check.sh', 'Bash', blocked, noParsers);
  assert.equal(claudeOutcome(result), 'fails-open:error');
  assert.match(result.stderr, /neither jq nor node/);

  const copy = mkdtempSync(join(tmpdir(), 'pretool-nolib-'));
  for (const script of GUARDS) {
    const target = join(copy, script);
    writeFileSync(target, readFileSync(join(HOOKS, script)));
    const broken = spawnSync('bash', [target], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: blocked }),
      cwd: ROOT,
      env: BASE_ENV,
      encoding: 'utf8',
    });
    assert.equal(claudeOutcome(broken), 'fails-open:error', script);
    assert.match(broken.stderr, /hook library missing/, script);
  }
});

test('a hung dependency times out and fails open under Claude semantics', () => {
  const bin = pathWithout(['jq']);
  writeFileSync(join(bin, 'jq'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
  const result = spawnSync('bash', [join(HOOKS, 'bash-safety-check.sh')], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm publish' } }),
    cwd: ROOT,
    env: { ...BASE_ENV, PATH: bin },
    encoding: 'utf8',
    timeout: 1000,
    killSignal: 'SIGKILL',
  });
  assert.equal(claudeOutcome(result), 'fails-open:timeout');
});

test('guards complete under their 5 s settings timeout', () => {
  const settings = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8'));
  const timeouts = settings.hooks.PreToolUse.flatMap(g => g.hooks).filter(h => GUARDS.some(s => h.command.includes(s)));
  for (const hook of timeouts) assert.equal(hook.timeout, 5);
  for (const script of GUARDS) {
    const result = spawnSync('bash', [join(HOOKS, script)], {
      input: JSON.stringify({ tool_name: script.startsWith('bash') ? 'Bash' : 'Write', tool_input: { command: 'pnpm test', file_path: abs('apps/web/lib/ok.ts'), content: 'x' } }),
      cwd: ROOT,
      env: BASE_ENV,
      encoding: 'utf8',
      timeout: 5000,
      killSignal: 'SIGKILL',
    });
    assert.equal(claudeOutcome(result), 'no-decision', script);
  }
});

test('guards never auto-allow: blocked, benign and failing runs emit no JSON decision', () => {
  const runs = [
    bash('git push --force origin main'),
    bash('pnpm test'),
    bash('rm -rf "$HOME/.cache/turbo"'),
    runGuard('bash-safety-check.sh', '', null, {}, '{bad'),
    runGuard('file-protection-check.sh', 'Write', { file_path: abs('apps/web/lib/ok.ts'), content: 'x' }),
  ];
  for (const run of runs) {
    assert.ok(!/permissionDecision|"allow"/.test(run.stdout + run.stderr));
    claudeOutcome(run);
  }
});

test('guards ignore tools they do not understand', () => {
  for (const script of GUARDS) {
    assertAllowed(runGuard(script, 'Read', { file_path: abs('apps/web/middleware.ts') }), `${script} Read`);
    assertAllowed(runGuard(script, 'mcp__linear__list_issues', { query: 'npm publish' }), `${script} MCP`);
  }
});

test('guards use the node parser when jq is unavailable', () => {
  const env = { PATH: pathWithout(['jq']) };
  assertBlocked(bash('git push --force origin main', env), 'no-jq force push');
  assertAllowed(bash('pnpm test 2> /dev/null', env), 'no-jq benign');
  assertBlocked(
    runGuard('file-protection-check.sh', 'Write', { file_path: abs('apps/web/middleware.ts'), content: 'x' }, env),
    'no-jq middleware'
  );
  assert.equal(claudeOutcome(runGuard('bash-safety-check.sh', '', null, env, '{bad')), 'fails-open:error');
});

test('every settings.json PreToolUse chain blocks when any member blocks', () => {
  const settings = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8'));
  const chains = Object.fromEntries(
    settings.hooks.PreToolUse.map(group => [group.matcher, group.hooks.map(h => h.command)])
  );
  assert.deepEqual(
    chains.Bash.map(c => c.match(/\.claude\/hooks\/[\w.-]+/)[0]),
    ['.claude/hooks/bash-safety-check.sh', '.claude/hooks/prod-db-session-guard.mjs']
  );
  assert.deepEqual(
    chains['Edit|Write'].map(c => c.match(/\.claude\/hooks\/[\w.-]+/)[0]),
    GUARDS.slice(1).map(s => `.claude/hooks/${s}`)
  );

  const runChain = (commands, toolName, toolInput) =>
    commands.map(command =>
      spawnSync('bash', ['-c', command], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: ROOT, tool_name: toolName, tool_input: toolInput }),
        cwd: ROOT,
        env: { ...BASE_ENV },
        encoding: 'utf8',
      }).status
    );

  assert.deepEqual(runChain(chains.Bash, 'Bash', { command: 'git push --force origin main' }), [2, 0]);
  assert.deepEqual(
    runChain(chains.Bash, 'Bash', { command: 'psql "$DATABASE_URL" -c "SET ROLE readonly"' }),
    [0, 2]
  );
  assert.deepEqual(runChain(chains.Bash, 'Bash', { command: 'pnpm test' }), [0, 0]);
  assert.deepEqual(
    runChain(chains['Edit|Write'], 'Write', { file_path: abs('apps/web/middleware.ts'), content: 'x' }),
    [2, 0, 0]
  );
  assert.deepEqual(
    runChain(chains['Edit|Write'], 'Write', { file_path: abs('apps/web/lib/ok.ts'), content: 'export {}' }),
    [0, 0, 0]
  );
});
