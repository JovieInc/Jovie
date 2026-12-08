import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseAddedLines } from '../anti-slop/docs-first.mjs';
import { execFileSync } from '../lib/child-process.mjs';
import {
  diffForCommit,
  emitMetricLine,
  evaluateFirstAttempt,
  loadRules,
  METRIC_LOG_PREFIX,
  main,
  pathMatchesGlobs,
  resolveFirstCommitSha,
  resolveRangeFromEnv,
  runFirstAttemptCheck,
  SCHEMA,
} from './first-attempt-invariants.mjs';

const rules = loadRules();

/** @param {Record<string, string | undefined>} snapshot */
function restoreEnvSnapshot(snapshot) {
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

/** @param {string} runMode */
function cliEnv(runMode) {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, RUN_MODE: runMode };
  delete env.GITHUB_EVENT_PATH;
  delete env.GITHUB_BASE_SHA;
  delete env.GITHUB_HEAD_SHA;
  return env;
}

function git(repo, args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trimEnd();
}

function initRepo(t) {
  const repo = mkdtempSync(resolve(tmpdir(), 'first-attempt-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.email', 'agent@test.local']);
  git(repo, ['config', 'user.name', 'Agent']);
  writeFileSync(resolve(repo, 'README.md'), 'base\n');
  git(repo, ['add', 'README.md']);
  git(repo, ['commit', '-m', 'base']);
  return repo;
}

test('resolveFirstCommitSha rejects invalid head shas', () => {
  assert.equal(
    resolveFirstCommitSha({ base: 'a'.repeat(40), head: 'not-a-sha' }),
    null
  );
});

test('resolveFirstCommitSha returns null when rev-list fails', () => {
  assert.equal(
    resolveFirstCommitSha({
      base: 'a'.repeat(40),
      head: 'b'.repeat(40),
      root: '/definitely/not/a/git/repo',
    }),
    null
  );
});

test('monitor scripts forbid createIssue on added lines', () => {
  const diff = `diff --git a/scripts/bar-monitor.mjs b/scripts/bar-monitor.mjs
+++ b/scripts/bar-monitor.mjs
@@ -0,0 +1,1 @@
+await createIssue(payload);
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(diff), rules).ok, false);
});

test('resolveRangeFromEnv returns null when unset', () => {
  const prior = {
    GITHUB_EVENT_PATH: process.env.GITHUB_EVENT_PATH,
    GITHUB_BASE_SHA: process.env.GITHUB_BASE_SHA,
    GITHUB_HEAD_SHA: process.env.GITHUB_HEAD_SHA,
    argv: process.argv,
  };
  delete process.env.GITHUB_EVENT_PATH;
  delete process.env.GITHUB_BASE_SHA;
  delete process.env.GITHUB_HEAD_SHA;
  process.argv = ['node', 'script.mjs'];
  try {
    assert.equal(resolveRangeFromEnv(), null);
  } finally {
    process.argv = prior.argv;
    restoreEnvSnapshot({
      GITHUB_EVENT_PATH: prior.GITHUB_EVENT_PATH,
      GITHUB_BASE_SHA: prior.GITHUB_BASE_SHA,
      GITHUB_HEAD_SHA: prior.GITHUB_HEAD_SHA,
    });
  }
});

test('resolveFirstCommitSha picks the oldest commit on the branch', t => {
  const repo = initRepo(t);
  const base = git(repo, ['rev-parse', 'HEAD']);
  writeFileSync(resolve(repo, 'a.txt'), 'a\n');
  git(repo, ['add', 'a.txt']);
  git(repo, ['commit', '-m', 'first agent commit']);
  const first = git(repo, ['rev-parse', 'HEAD']);
  writeFileSync(resolve(repo, 'b.txt'), 'b\n');
  git(repo, ['add', 'b.txt']);
  git(repo, ['commit', '-m', 'follow-up']);
  const head = git(repo, ['rev-parse', 'HEAD']);
  assert.equal(resolveFirstCommitSha({ base, head, root: repo }), first);
});

test('monitor scripts forbid raw issueCreate on added lines', () => {
  const diff = `diff --git a/scripts/foo-monitor.mjs b/scripts/foo-monitor.mjs
+++ b/scripts/foo-monitor.mjs
@@ -0,0 +1,2 @@
+await client.issueCreate({ title: 'red' });
+`;
  const files = parseAddedLines(diff);
  const result = evaluateFirstAttempt(files, rules);
  assert.equal(result.ok, false);
  assert.match(result.violations[0].ruleId, /monitor-linear-fingerprint/);
  assert.ok(
    result.correctionTurnHint.includes('upsertLinearIssueByTitleFingerprint')
  );
});

test('smart link requiredWhen passes when /l/ is present', () => {
  const good = `diff --git a/apps/web/lib/smart-link-mvp/foo.ts b/apps/web/lib/smart-link-mvp/foo.ts
+++ b/apps/web/lib/smart-link-mvp/foo.ts
@@ -0,0 +1,2 @@
+const pageUrl = new URL(\`/l/\${code}\`, origin);
+const shortUrl = pageUrl;
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(good), rules).ok, true);
});

test('smart link generators require /l/ when adding pageUrl', () => {
  const bad = `diff --git a/apps/web/lib/smart-link-mvp/foo.ts b/apps/web/lib/smart-link-mvp/foo.ts
+++ b/apps/web/lib/smart-link-mvp/foo.ts
@@ -0,0 +1,1 @@
+const pageUrl = new URL('/links/x', origin);
+`;
  const good = `diff --git a/apps/web/lib/smart-link-mvp/foo.ts b/apps/web/lib/smart-link-mvp/foo.ts
+++ b/apps/web/lib/smart-link-mvp/foo.ts
@@ -0,0 +1,1 @@
+const pageUrl = new URL(\`/l/\${code}\`, origin);
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(bad), rules).ok, false);
  assert.equal(evaluateFirstAttempt(parseAddedLines(good), rules).ok, true);
});

test('first-attempt-ok waives a flagged line', () => {
  const diff = `diff --git a/scripts/foo-monitor.mjs b/scripts/foo-monitor.mjs
+++ b/scripts/foo-monitor.mjs
@@ -0,0 +1,2 @@
+// first-attempt-ok: fixture records raw issueCreate string only
+const q = 'issueCreate(';
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(diff), rules).ok, true);
});

test('first-attempt-ok on the previous line waives the next line', () => {
  const diff = `diff --git a/scripts/foo-monitor.mjs b/scripts/foo-monitor.mjs
+++ b/scripts/foo-monitor.mjs
@@ -0,0 +1,2 @@
+// first-attempt-ok: fixture
+await client.issueCreate({});
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(diff), rules).ok, true);
});

test('runFirstAttemptCheck integrates git first commit only', t => {
  const repo = initRepo(t);
  const base = git(repo, ['rev-parse', 'HEAD']);
  mkdirSync(resolve(repo, 'scripts'), { recursive: true });
  writeFileSync(
    resolve(repo, 'scripts', 'synthetic-monitor.mjs'),
    "export const x = 'issueCreate(';\n"
  );
  git(repo, ['add', 'scripts/synthetic-monitor.mjs']);
  git(repo, ['commit', '-m', 'bad first']);
  const firstHead = git(repo, ['rev-parse', 'HEAD']);
  writeFileSync(resolve(repo, 'fix.txt'), 'ok\n');
  git(repo, ['add', 'fix.txt']);
  git(repo, ['commit', '-m', 'fix later']);
  const head = git(repo, ['rev-parse', 'HEAD']);
  const result = runFirstAttemptCheck({ base, head, root: repo });
  assert.equal(result.firstCommit, firstHead);
  assert.equal(result.ok, false);
  assert.ok(diffForCommit(firstHead, repo).includes('issueCreate'));
});

test('source-validation workflow exposes advisory first-attempt step', () => {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
  const workflow = readFileSync(
    resolve(repoRoot, '.github/workflows/source-validation.yml'),
    'utf8'
  );
  const name = 'Agent first-attempt invariants (advisory)';
  assert.ok(workflow.includes(name));
  const start = workflow.indexOf(`- name: ${name}`);
  assert.ok(start > 0);
  const end = workflow.indexOf('\n      - name:', start + 1);
  const step = workflow.slice(start, end > start ? end : start + 1200);
  assert.match(step, /continue-on-error:\s*\$\{\{\s*true\s*\}\}/u);
  assert.match(step, /agent-context:first-attempt/u);
  assert.match(step, /RUN_MODE:\s*report/u);
  assert.match(
    step,
    /GITHUB_BASE_SHA:\s*\$\{\{\s*github\.event\.pull_request\.base\.sha\s*\}\}/u
  );
  assert.doesNotMatch(step, /git\s+fetch/u);
});

test('pathMatchesGlobs honors exclude patterns via evaluateFirstAttempt', () => {
  assert.equal(
    pathMatchesGlobs('scripts/lib/linear-issue-intake.mjs', ['scripts/lib/**']),
    true
  );
  const diff = `diff --git a/scripts/lib/linear-issue-intake.mjs b/scripts/lib/linear-issue-intake.mjs
+++ b/scripts/lib/linear-issue-intake.mjs
@@ -0,0 +1,1 @@
+await issueCreate(input);
+`;
  assert.equal(evaluateFirstAttempt(parseAddedLines(diff), rules).ok, true);
});

test('loadRules rejects unknown schema', () => {
  const rulesPath = resolve(tmpdir(), `bad-rules-${Date.now()}.json`);
  writeFileSync(rulesPath, JSON.stringify({ schema: 'other' }));
  assert.throws(() => loadRules(rulesPath), /Expected rules schema/);
});

test('runFirstAttemptCheck skips when branch has no commits', () => {
  const base = 'a'.repeat(40);
  const head = 'b'.repeat(40);
  const result = runFirstAttemptCheck({
    base,
    head,
    root: process.cwd(),
  });
  assert.equal(result.skipped, 'no_commits_on_branch');
  assert.equal(result.ok, true);
});

test('resolveRangeFromEnv reads argv shas', t => {
  const base = 'c'.repeat(40);
  const head = 'd'.repeat(40);
  const prior = {
    argv: process.argv,
    GITHUB_EVENT_PATH: process.env.GITHUB_EVENT_PATH,
    GITHUB_BASE_SHA: process.env.GITHUB_BASE_SHA,
    GITHUB_HEAD_SHA: process.env.GITHUB_HEAD_SHA,
  };
  delete process.env.GITHUB_EVENT_PATH;
  delete process.env.GITHUB_BASE_SHA;
  delete process.env.GITHUB_HEAD_SHA;
  process.argv = ['node', 'script.mjs', base, head];
  t.after(() => {
    process.argv = prior.argv;
    restoreEnvSnapshot({
      GITHUB_EVENT_PATH: prior.GITHUB_EVENT_PATH,
      GITHUB_BASE_SHA: prior.GITHUB_BASE_SHA,
      GITHUB_HEAD_SHA: prior.GITHUB_HEAD_SHA,
    });
  });
  assert.deepEqual(resolveRangeFromEnv(), { base, head });
});

test('resolveRangeFromEnv ignores events without pull_request shas', t => {
  const base = '8'.repeat(40);
  const head = '9'.repeat(40);
  const eventPath = resolve(tmpdir(), `pr-event-empty-${Date.now()}.json`);
  writeFileSync(eventPath, JSON.stringify({ action: 'edited' }));
  const prior = {
    GITHUB_EVENT_PATH: process.env.GITHUB_EVENT_PATH,
    GITHUB_BASE_SHA: process.env.GITHUB_BASE_SHA,
    GITHUB_HEAD_SHA: process.env.GITHUB_HEAD_SHA,
    argv: process.argv,
  };
  process.env.GITHUB_EVENT_PATH = eventPath;
  delete process.env.GITHUB_BASE_SHA;
  delete process.env.GITHUB_HEAD_SHA;
  process.argv = ['node', 'script.mjs', base, head];
  t.after(() => {
    process.argv = prior.argv;
    restoreEnvSnapshot({
      GITHUB_EVENT_PATH: prior.GITHUB_EVENT_PATH,
      GITHUB_BASE_SHA: prior.GITHUB_BASE_SHA,
      GITHUB_HEAD_SHA: prior.GITHUB_HEAD_SHA,
    });
  });
  assert.deepEqual(resolveRangeFromEnv(), { base, head });
});

test('emitMetricLine prints metric prefix json', () => {
  const line = emitMetricLine({
    ok: true,
    violations: [],
    firstCommit: null,
    skipped: null,
  });
  assert.match(line, new RegExp(`^${METRIC_LOG_PREFIX}`));
  assert.match(line, /"ok":true/);
});

test('main uses report mode exit code on violations', t => {
  const repo = initRepo(t);
  const base = git(repo, ['rev-parse', 'HEAD']);
  mkdirSync(resolve(repo, 'scripts'), { recursive: true });
  writeFileSync(
    resolve(repo, 'scripts', 'synthetic-intake.mjs'),
    "export const x = 'issueCreate(';\n"
  );
  git(repo, ['add', 'scripts/synthetic-intake.mjs']);
  git(repo, ['commit', '-m', 'bad']);
  const head = git(repo, ['rev-parse', 'HEAD']);
  const priorMode = process.env.RUN_MODE;
  process.env.RUN_MODE = 'report';
  t.after(() => {
    if (priorMode === undefined) delete process.env.RUN_MODE;
    else process.env.RUN_MODE = priorMode;
  });
  const result = main({ base, head, root: repo });
  assert.equal(result.ok, false);
  assert.equal(process.exitCode ?? 0, 0);
});

test('loadRules loads default rules file', () => {
  const loaded = loadRules();
  assert.equal(loaded.schema, SCHEMA);
});

test('diffForCommit works for the initial commit', t => {
  const repo = initRepo(t);
  const sha = git(repo, ['rev-parse', 'HEAD']);
  assert.match(diffForCommit(sha, repo), /README/);
});

test('resolveRangeFromEnv reads pull_request event file', t => {
  const base = 'e'.repeat(40);
  const head = 'f'.repeat(40);
  const eventPath = resolve(tmpdir(), `pr-event-${Date.now()}.json`);
  writeFileSync(
    eventPath,
    JSON.stringify({
      pull_request: { base: { sha: base }, head: { sha: head } },
    })
  );
  const prior = process.env.GITHUB_EVENT_PATH;
  process.env.GITHUB_EVENT_PATH = eventPath;
  t.after(() => {
    if (prior === undefined) delete process.env.GITHUB_EVENT_PATH;
    else process.env.GITHUB_EVENT_PATH = prior;
  });
  assert.deepEqual(resolveRangeFromEnv(), { base, head });
});

test('resolveRangeFromEnv reads GITHUB_BASE_SHA and GITHUB_HEAD_SHA', t => {
  const base = '1'.repeat(40);
  const head = '2'.repeat(40);
  const prior = {
    GITHUB_BASE_SHA: process.env.GITHUB_BASE_SHA,
    GITHUB_HEAD_SHA: process.env.GITHUB_HEAD_SHA,
    GITHUB_EVENT_PATH: process.env.GITHUB_EVENT_PATH,
  };
  delete process.env.GITHUB_EVENT_PATH;
  process.env.GITHUB_BASE_SHA = base;
  process.env.GITHUB_HEAD_SHA = head;
  t.after(() => restoreEnvSnapshot(prior));
  assert.deepEqual(resolveRangeFromEnv(), { base, head });
});

test('main throws when range cannot be resolved', t => {
  const prior = {
    GITHUB_EVENT_PATH: process.env.GITHUB_EVENT_PATH,
    GITHUB_BASE_SHA: process.env.GITHUB_BASE_SHA,
    GITHUB_HEAD_SHA: process.env.GITHUB_HEAD_SHA,
  };
  delete process.env.GITHUB_EVENT_PATH;
  delete process.env.GITHUB_BASE_SHA;
  delete process.env.GITHUB_HEAD_SHA;
  const priorArgv = process.argv;
  process.argv = ['node', 'script.mjs'];
  t.after(() => {
    process.argv = priorArgv;
    restoreEnvSnapshot(prior);
  });
  assert.throws(() => main(), /Need pull_request shas/);
});

test('diffForCommit falls back to show when diff is empty', () => {
  let calls = 0;
  const patch = 'diff --git a/x b/x\n+line\n';
  const out = diffForCommit('a'.repeat(40), process.cwd(), args => {
    calls += 1;
    if (args[0] === 'diff') return '   \n';
    assert.equal(args[0], 'show');
    return patch;
  });
  assert.equal(calls, 2);
  assert.equal(out, patch);
});

test('diffForCommit falls back to show when diff fails', () => {
  let calls = 0;
  const patch = 'diff --git a/x b/x\n';
  const out = diffForCommit('a'.repeat(40), process.cwd(), args => {
    calls += 1;
    if (args[0] === 'diff') throw new Error('no parent');
    assert.equal(args[0], 'show');
    return patch;
  });
  assert.equal(calls, 2);
  assert.equal(out, patch);
});

test('CLI reports missing range in report mode', () => {
  const script = fileURLToPath(
    new URL('./first-attempt-invariants.mjs', import.meta.url)
  );
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: cliEnv('report'),
  });
  assert.equal(result.status, 0);
  assert.match(result.stderr, /Need pull_request shas/);
});

test('CLI missing range exits 1 in enforce mode', () => {
  const script = fileURLToPath(
    new URL('./first-attempt-invariants.mjs', import.meta.url)
  );
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: cliEnv('enforce'),
  });
  assert.equal(result.status, 1);
});

test('main enforce mode sets exit code on violations', t => {
  const repo = initRepo(t);
  const base = git(repo, ['rev-parse', 'HEAD']);
  mkdirSync(resolve(repo, 'scripts'), { recursive: true });
  writeFileSync(
    resolve(repo, 'scripts', 'synthetic-intake.mjs'),
    "export const x = 'issueCreate(';\n"
  );
  git(repo, ['add', 'scripts/synthetic-intake.mjs']);
  git(repo, ['commit', '-m', 'bad']);
  const head = git(repo, ['rev-parse', 'HEAD']);
  const priorMode = process.env.RUN_MODE;
  const priorExitCode = process.exitCode;
  process.env.RUN_MODE = 'enforce';
  t.after(() => {
    if (priorMode === undefined) delete process.env.RUN_MODE;
    else process.env.RUN_MODE = priorMode;
    process.exitCode = priorExitCode;
  });
  const result = main({ base, head, root: repo });
  assert.equal(result.ok, false);
  assert.equal(process.exitCode, 1);
});

test('CLI entry runs in report mode', t => {
  const repo = initRepo(t);
  const base = git(repo, ['rev-parse', 'HEAD']);
  writeFileSync(resolve(repo, 'noop.txt'), 'x\n');
  git(repo, ['add', 'noop.txt']);
  git(repo, ['commit', '-m', 'noop']);
  const head = git(repo, ['rev-parse', 'HEAD']);
  const script = fileURLToPath(
    new URL('./first-attempt-invariants.mjs', import.meta.url)
  );
  const result = execFileSync(process.execPath, [script, base, head], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, RUN_MODE: 'report' },
  });
  assert.match(result, /first-attempt-invariants-metric\/v1/);
});
