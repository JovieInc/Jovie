import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./first-attempt-invariants.mjs', import.meta.url)
);

import {
  evaluateFirstAttemptInvariantText,
  resolveFirstCommitAgentsMd,
  runFirstAttemptInvariants,
} from './first-attempt-invariants.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('evaluateFirstAttemptInvariantText passes on repository AGENTS.md', () => {
  const text = readFileSync(resolve(root, 'AGENTS.md'), 'utf8');
  const result = evaluateFirstAttemptInvariantText(text);
  assert.equal(result.ok, true, JSON.stringify(result.results));
});

test('evaluateFirstAttemptInvariantText fails when core lines are stripped', () => {
  const result = evaluateFirstAttemptInvariantText('# stub\n');
  assert.equal(result.ok, false);
});

test('resolveFirstCommitAgentsMd falls back to worktree without merge base', () => {
  const resolved = resolveFirstCommitAgentsMd(root, { baseRef: 'origin/none' });
  assert.equal(resolved.ref, 'worktree');
  assert.match(resolved.text, /Every-layer fixes/);
});

test('runFirstAttemptInvariants writes metrics JSON', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'first-attempt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    resolve(dir, 'AGENTS.md'),
    readFileSync(resolve(root, 'AGENTS.md'))
  );
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'a@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'a'], { cwd: dir });
  execFileSync('git', ['add', 'AGENTS.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  const out = resolve(dir, 'artifacts/metrics/first-attempt-invariants.json');
  const result = runFirstAttemptInvariants(dir, { outPath: out });
  assert.equal(result.ok, true);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).ok, true);
});

test('resolveFirstCommitAgentsMd reads the first commit on a PR branch', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'first-commit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(resolve(dir, 'AGENTS.md'), 'stale\n');
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'a@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'a'], { cwd: dir });
  execFileSync('git', ['add', 'AGENTS.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'main'], { cwd: dir });
  execFileSync('git', ['checkout', '-b', 'cursor/test'], { cwd: dir });
  writeFileSync(
    resolve(dir, 'AGENTS.md'),
    readFileSync(resolve(root, 'AGENTS.md'))
  );
  execFileSync('git', ['add', 'AGENTS.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'agent'], { cwd: dir });
  const resolved = resolveFirstCommitAgentsMd(dir, { baseRef: 'main' });
  assert.match(resolved.text, /Every-layer fixes/);
  assert.notEqual(resolved.ref, 'worktree');
});

test('first-attempt invariants CLI reads repository AGENTS when no stdin', () => {
  const repo = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(repo.status, 0);
  assert.match(repo.stdout, /"ok": true/);
});

test('first-attempt invariants CLI accepts stdin and rejects stripped core', () => {
  const good = spawnSync(process.execPath, [script, '--stdin'], {
    input: readFileSync(resolve(root, 'AGENTS.md'), 'utf8'),
    encoding: 'utf8',
  });
  assert.equal(good.status, 0);
  const bad = spawnSync(process.execPath, [script, '--stdin'], {
    input: '# stripped\n',
    encoding: 'utf8',
  });
  assert.equal(bad.status, 1);
});
