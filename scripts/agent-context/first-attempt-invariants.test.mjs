import assert from 'node:assert/strict';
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
  evaluateFirstAttempt,
  loadRules,
  resolveFirstCommitSha,
  runFirstAttemptCheck,
} from './first-attempt-invariants.mjs';

const rules = loadRules();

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
});
