import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { javascriptFindings, scan } from './ci-test-hermeticity.mjs';
import { readCiContext } from './lib/ci-context.mjs';

test('normalizes synthetic CI events without consulting the runner', () => {
  for (const [event, ref, baseRef] of [
    ['pull_request', 'refs/pull/42/merge', 'main'],
    [
      'merge_group',
      'refs/heads/gh-readonly-queue/main/pr-42-fixture',
      undefined,
    ],
    ['push', 'refs/heads/main', undefined],
  ]) {
    const env = {
      GITHUB_EVENT_NAME: event,
      GITHUB_REF: ref,
      GITHUB_BASE_REF: baseRef,
      GITHUB_SHA: 'a'.repeat(40),
      TURBO_SCM_BASE: 'b'.repeat(40),
      GITHUB_RUN_ID: '4242',
      GITHUB_RUN_ATTEMPT: '2',
    };
    const context = readCiContext(env);
    env.GITHUB_EVENT_NAME = 'workflow_dispatch';
    assert.deepEqual(context, {
      mode: event,
      eventName: event,
      ref,
      baseRef,
      sha: 'a'.repeat(40),
      scmBase: 'b'.repeat(40),
      runId: '4242',
      runAttempt: '2',
    });
  }
  assert.equal(readCiContext({}).mode, 'local');
  assert.equal(readCiContext({ GITHUB_REF: 'refs/heads/main' }).mode, 'local');
  assert.equal(
    readCiContext({ GITHUB_EVENT_NAME: 'workflow_dispatch' }).mode,
    'other'
  );
});

test('finds direct reads and launches, not mentions or synthetic inputs', () => {
  assert.deepEqual(
    javascriptFindings(
      'sample.test.ts',
      [
        "import { env as runner } from 'node:process';",
        "import { execFileSync as invoke } from 'node:child_process';",
        'const context = readCiContext({ GITHUB_EVENT_NAME: "merge_group" });',
        'const fixture = "gh --version";',
        'const diagnostic = /process.env.GITHUB_REF/;',
        "process.env.GITHUB_REF = 'fake';",
        'delete process.env.GITHUB_REF;',
        "const ref = process.env?.['GITHUB_REF'];",
        'const { GITHUB_EVENT_NAME: event } = runner;',
        'const alias = process.env;',
        'const sha = alias.GITHUB_SHA;',
        "invoke('gh', ['--version']);",
        "spawnSync('bash', ['-lc', 'echo start && gh --version']);",
      ].join('\n')
    ),
    [
      { identity: 'env:GITHUB_REF', line: 8 },
      { identity: 'env:GITHUB_EVENT_NAME', line: 9 },
      { identity: 'env:GITHUB_SHA', line: 11 },
      { identity: 'gh:invoke', line: 12 },
      { identity: 'gh:spawnSync', line: 13 },
    ]
  );
});

test('blocks new hits against a Git baseline across both script roots', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-hermeticity-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'CI fixture');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  mkdirSync(join(cwd, 'scripts'));
  mkdirSync(join(cwd, '.github/scripts'), { recursive: true });
  const jsFile = 'scripts/existing.test.mjs';
  writeFileSync(join(cwd, jsFile), 'void process.env.GITHUB_REF;\n');
  git('add', '.');
  git('commit', '-m', 'baseline');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(join(cwd, jsFile), '\nvoid process.env.GITHUB_REF;\n');
  assert.deepEqual(scan(base, cwd), []);

  writeFileSync(
    join(cwd, jsFile),
    'void process.env.GITHUB_REF;\nvoid process.env.GITHUB_REF;\n'
  );
  writeFileSync(
    join(cwd, 'scripts/test_event.py'),
    'import os\nimport subprocess\nos.getenv("GITHUB_EVENT_NAME")\nsubprocess.run(["gh", "--version"])\n'
  );
  writeFileSync(
    join(cwd, '.github/scripts/event.test.sh'),
    '#!/bin/sh\nfake=\'echo $GITHUB_SHA; gh --version\'\necho "$GITHUB_SHA"\nif gh --version; then :; fi\n'
  );
  writeFileSync(
    join(cwd, 'scripts/not-a-test.mjs'),
    'void process.env.GITHUB_REF;\n'
  );
  assert.deepEqual(
    scan(base, cwd)
      .map(({ file, identity }) => `${file}:${identity}`)
      .sort(),
    [
      '.github/scripts/event.test.sh:env:GITHUB_SHA',
      '.github/scripts/event.test.sh:gh:shell',
      'scripts/existing.test.mjs:env:GITHUB_REF',
      'scripts/test_event.py:env:GITHUB_EVENT_NAME',
      'scripts/test_event.py:gh:subprocess.run',
    ]
  );
  assert.throws(() => scan('missing-base', cwd));
});
