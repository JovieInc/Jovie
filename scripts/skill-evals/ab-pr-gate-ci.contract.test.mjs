import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeCiReceipts } from './ab-pr-gate-ci.mjs';

/** @type {NodeJS.ProcessEnv} */
const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};
delete gitEnv.GIT_DIR;
delete gitEnv.GIT_WORK_TREE;
delete gitEnv.GIT_INDEX_FILE;

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    env: gitEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function initScopedRepo(root) {
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'ab-ci@test.invalid');
  git(root, 'config', 'user.name', 'ab-ci');
  mkdirSync(join(root, 'canon'), { recursive: true });
  writeFileSync(join(root, 'canon', 'a.md'), 'base-a\n');
  writeFileSync(join(root, 'canon', 'b.md'), 'base-b\n');
  git(root, 'add', 'canon');
  git(root, 'commit', '-q', '-m', 'base');
  const base = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'canon', 'a.md'), 'head-a\n');
  writeFileSync(join(root, 'canon', 'b.md'), 'head-b\n');
  git(root, 'add', 'canon');
  git(root, 'commit', '-q', '-m', 'head');
  const head = git(root, 'rev-parse', 'HEAD');
  return { base, head };
}

test('writeCiReceipts reads a self-contained git repo via cwd', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'ab-ci-repo-'));
  const outDir = mkdtempSync(join(tmpdir(), 'ab-ci-out-'));
  t.after(() => {
    rmSync(repo, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  });
  const { base, head } = initScopedRepo(repo);

  const result = await writeCiReceipts({
    base,
    head,
    cwd: repo,
    outDir,
    run: async () => ({ text: '{"answer":"scoped"}' }),
  });
  assert.equal(result.action, 'written');
  assert.equal(result.scoped.length, 2);
  assert.deepEqual(result.scoped, ['canon/a.md', 'canon/b.md']);
});
