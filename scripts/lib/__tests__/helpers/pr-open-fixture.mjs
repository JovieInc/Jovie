import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from '../../child-process.mjs';

/** Shared pr-open test fixtures (pr-open.test.mjs, pr-open-recheck.contract.test.mjs). */
export function ok(data) {
  return okText(JSON.stringify(data));
}
export function okText(stdout) {
  return { status: 0, stdout, stderr: '' };
}

/** A fake runner for the PR-diff, classifier and admission reads pr-open makes. */
export function fakeDiffRunner(command, args) {
  if (command === 'git' && args[0] === 'rev-parse')
    return okText(args[1] === 'HEAD' ? 'c'.repeat(40) : args[1]);
  if (command === 'git' && args[0] === 'show') {
    assert.equal(
      args[1],
      'origin/main:scripts/lib/product-lane-classifier.mjs'
    );
    return okText('// trusted');
  }
  if (command === 'git' && args[0] === 'merge-base') return okText('base');
  if (command === 'git' && args[0] === 'log')
    throw new Error('must never read unrelated checkout subjects');
  // A claim never fails open, so admission answers with a real decision here.
  if (command === 'python3' && args[0] === 'scripts/lanes/pr_wip.py')
    return args[1] === 'recheck'
      ? ok({ known: true, duplicate: false })
      : ok({ allowed: true, known: true, reason: 'within-capacity' });
  return args.includes('--plan') ? ok({ applicable: false }) : okText('');
}

/** A throwaway repo with origin/main one commit behind HEAD. */
export function localRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), 'pr-open-repo-'));
  const git = args => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  // Upkeep left running after a commit races cleanup (see quiet-git-config).
  git(['config', 'maintenance.auto', 'false']);
  git(['config', 'gc.auto', '0']);
  writeFileSync(path.join(repo, 'base.txt'), 'base');
  git(['add', '.']);
  git(['-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'base']);
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  writeFileSync(path.join(repo, 'new.txt'), 'new');
  git(['add', '.']);
  git(['-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'chore: change']);
  return {
    repo,
    cleanup: () => rmSync(repo, { recursive: true, force: true }),
  };
}
