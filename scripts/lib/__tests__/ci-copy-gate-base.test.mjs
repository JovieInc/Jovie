// ci-lane: script-contract-vitest
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { changedFilesBase, runCopyGate } from '../../ci-fast-lanes.mjs';

const DELETED = 'apps/web/components/homepage/RetiredPhone.tsx';
const cleanups = [];

function repoWithDeletionOnMain() {
  const repository = mkdtempSync(join(tmpdir(), 'ci-copy-base-'));
  cleanups.push(repository);
  const git = (...args) =>
    execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'CI test');
  git('config', 'user.email', 'ci-test@example.invalid');
  mkdirSync(dirname(join(repository, DELETED)), { recursive: true });
  writeFileSync(join(repository, DELETED), 'export const Phone = 1;\n');
  git('add', '.');
  git('-c', 'commit.gpgsign=false', 'commit', '-m', 'base');
  rmSync(join(repository, DELETED));
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-m', 'delete phone');
  // A push to main: the fetched origin/main is the commit being checked.
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return repository;
}

function stubPnpm() {
  const bin = mkdtempSync(join(tmpdir(), 'ci-copy-bin-'));
  cleanups.push(bin);
  const log = join(bin, 'argv.log');
  writeFileSync(
    join(bin, 'pnpm'),
    `#!/bin/sh\nprintf '%s\\n' "$@" >> "${log}"\nexit 0\n`,
    { mode: 0o755 }
  );
  vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
  return () => readFileSync(log, 'utf8').trim().split('\n');
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const path of cleanups.splice(0))
    rmSync(path, { recursive: true, force: true });
});

describe('copy gate diff base on a push to main', () => {
  it('judges the pushed change against the base its file list came from', () => {
    const repository = repoWithDeletionOnMain();
    const readArgs = stubPnpm();
    vi.stubEnv('GITHUB_EVENT_NAME', 'push');
    vi.stubEnv('TURBO_SCM_BASE', '');
    vi.stubEnv('GITHUB_BASE_REF', '');

    const result = runCopyGate(repository);

    expect(result.code, result.output).toBe(0);
    const args = readArgs();
    const base = args[args.indexOf('--diff-base') + 1];
    // origin/main...HEAD is empty here, which hid the deletion and made the
    // CLI read a file that no longer exists.
    expect(base).not.toBe('origin/main');
    expect(base).toBe(changedFilesBase(repository));
    expect(args).toContain(DELETED);
  });
});
