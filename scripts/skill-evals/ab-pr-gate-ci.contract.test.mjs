import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeCiReceipts } from './ab-pr-gate-ci.mjs';

const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};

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
  writeFileSync(join(root, 'canon', 'a.json'), '{"v":"base-a"}\n');
  writeFileSync(join(root, 'canon', 'b.json'), '{"v":"base-b"}\n');
  git(root, 'add', 'canon');
  git(root, 'commit', '-q', '-m', 'base');
  const base = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'canon', 'a.json'), '{"v":"head-a"}\n');
  writeFileSync(join(root, 'canon', 'b.json'), '{"v":"head-b"}\n');
  git(root, 'add', 'canon');
  git(root, 'commit', '-q', '-m', 'head');
  const head = git(root, 'rev-parse', 'HEAD');
  return { base, head };
}

test('writeCiReceipts evaluates scoped files in parallel', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'ab-ci-repo-'));
  const outDir = mkdtempSync(join(tmpdir(), 'ab-ci-out-'));
  t.after(() => {
    rmSync(repo, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  });
  const { base, head } = initScopedRepo(repo);

  let inflight = 0;
  let maxInflight = 0;
  const mockRun = async () => {
    inflight += 1;
    maxInflight = Math.max(maxInflight, inflight);
    await new Promise(resolve => setTimeout(resolve, 40));
    inflight -= 1;
    return { text: '{"answer":"parallel"}' };
  };

  const result = await writeCiReceipts({
    base,
    head,
    cwd: repo,
    outDir,
    run: mockRun,
  });
  assert.equal(result.action, 'written');
  assert.equal(result.scoped.length, 2);
  assert.ok(maxInflight >= 2, `expected concurrent evals, saw ${maxInflight}`);
});
