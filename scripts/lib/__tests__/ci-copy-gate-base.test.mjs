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
import { readCiContext } from '../ci-context.mjs';

const DELETED = 'apps/web/components/homepage/RetiredPhone.tsx';
const cleanups = [];

function repoWithDeletionOnMain(originTip) {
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
  git('update-ref', 'refs/remotes/origin/main', originTip);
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

describe('copy gate diff base', () => {
  it.each([
    ['pull_request', 'refs/pull/42/merge', 'HEAD^1', 'origin/main'],
    [
      'merge_group',
      'refs/heads/gh-readonly-queue/main/pr-42-fixture',
      'HEAD^1',
      null,
    ],
    ['push', 'refs/heads/main', 'HEAD', 'HEAD^1'],
  ])(
    'uses the same %s base for file selection and copy rules',
    (event, ref, originTip, expectedBase) => {
      const repository = repoWithDeletionOnMain(originTip);
      const readArgs = stubPnpm();
      const context = readCiContext({
        GITHUB_EVENT_NAME: event,
        GITHUB_REF: ref,
        GITHUB_BASE_REF: 'main',
      });

      const result = runCopyGate(repository, context);

      expect(result.code, result.output).toBe(0);
      const args = readArgs();
      const base = args[args.indexOf('--diff-base') + 1];
      expect(base).toBe(changedFilesBase(repository, context));
      expect(base).toBe(
        expectedBase ??
          execFileSync('git', ['rev-parse', 'HEAD^1'], {
            cwd: repository,
            encoding: 'utf8',
          }).trim()
      );
      expect(args).toContain(DELETED);
    }
  );
});
