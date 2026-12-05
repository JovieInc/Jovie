import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  changedFiles,
  runBiome,
  runCopyGate,
  runEslintServerBoundaries,
} from '../../ci-fast-lanes.mjs';

describe('CI filename argv boundary (JOV-7573)', () => {
  // Changed filenames are attacker-adjacent input: a name like
  // `$(touch marker).ts` must reach git/biome/eslint literally, never via
  // /bin/sh, and must survive newline splitting (git -z) intact.
  function makeRepo(files) {
    const repository = mkdtempSync(join(tmpdir(), 'ci-argv-boundary-'));
    const git = (...args) =>
      execFileSync('git', args, {
        maxBuffer: 256 * 1024 * 1024,
        cwd: repository,
        encoding: 'utf8',
      });
    git('init', '-b', 'main');
    git('config', 'user.name', 'CI test');
    git('config', 'user.email', 'ci-test@example.invalid');
    writeFileSync(join(repository, 'base.txt'), 'base\n');
    git('add', '.');
    git('commit', '-m', 'base');
    for (const name of files) {
      mkdirSync(dirname(join(repository, name)), { recursive: true });
      writeFileSync(join(repository, name), 'x\n');
    }
    git('add', '-A');
    git('commit', '-m', 'hostile names');
    return repository;
  }

  function stubPnpm(directory, exit = '0') {
    const log = join(directory, 'pnpm-argv.log');
    writeFileSync(
      join(directory, 'pnpm'),
      `#!/bin/sh\nprintf '%s\\n' "$@" >> "$ARGV_LOG"\nexit "$STUB_EXIT"\n`,
      { mode: 0o755 }
    );
    vi.stubEnv('ARGV_LOG', log);
    vi.stubEnv('STUB_EXIT', exit);
    vi.stubEnv('PATH', `${directory}:${process.env.PATH}`);
    return () =>
      existsSync(log)
        ? readFileSync(log, 'utf8').split('\n').filter(Boolean)
        : [];
  }

  it('returns hostile filenames literally without shell interpretation', () => {
    const repository = makeRepo([
      'pwned$(touch SHOULD_NOT_EXIST_A).ts',
      'pwned`touch SHOULD_NOT_EXIST_B`.ts',
      'with space.ts',
      "apost'rophe.ts",
      'uni-é.ts',
      'line\nbreak.ts',
      '-leading-dash.ts',
    ]);
    try {
      vi.stubEnv('GITHUB_EVENT_NAME', 'push');
      vi.stubEnv('TURBO_SCM_BASE', '');
      const files = changedFiles(['*.ts'], repository);
      expect([...files].sort()).toEqual(
        [
          '-leading-dash.ts',
          "apost'rophe.ts",
          'line\nbreak.ts',
          'pwned$(touch SHOULD_NOT_EXIST_A).ts',
          'pwned`touch SHOULD_NOT_EXIST_B`.ts',
          'uni-é.ts',
          'with space.ts',
        ].sort()
      );
      expect(existsSync(join(repository, 'SHOULD_NOT_EXIST_A'))).toBe(false);
      expect(existsSync(join(repository, 'SHOULD_NOT_EXIST_B'))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(repository, { recursive: true, force: true });
    }
  });

  it('passes hostile filenames to biome literally and propagates its exit', () => {
    const name = 'pwned$(touch SHOULD_NOT_EXIST_BIOME).ts';
    const repository = makeRepo([name]);
    const bin = mkdtempSync(join(tmpdir(), 'ci-argv-bin-'));
    const readArgs = stubPnpm(bin, '7');
    try {
      vi.stubEnv('GITHUB_EVENT_NAME', 'push');
      vi.stubEnv('TURBO_SCM_BASE', '');
      const result = runBiome(repository);
      expect(result.code, result.output).toBe(7);
      const args = readArgs();
      expect(args.slice(0, 4)).toEqual([
        'biome',
        'ci',
        '--reporter=github',
        '--no-errors-on-unmatched',
      ]);
      expect(args).toContain(name);
      expect(existsSync(join(repository, 'SHOULD_NOT_EXIST_BIOME'))).toBe(
        false
      );
    } finally {
      vi.unstubAllEnvs();
      rmSync(repository, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('passes hostile filenames to the copy gate literally and propagates its exit', () => {
    const name = 'apps/web/content/pwned$(touch SHOULD_NOT_EXIST_COPY).md';
    const repository = makeRepo([name]);
    const bin = mkdtempSync(join(tmpdir(), 'ci-argv-bin-'));
    const readArgs = stubPnpm(bin, '7');
    try {
      vi.stubEnv('GITHUB_EVENT_NAME', 'push');
      vi.stubEnv('TURBO_SCM_BASE', '');
      vi.stubEnv('GITHUB_BASE_REF', 'main');
      const result = runCopyGate(repository);
      expect(result.code, result.output).toBe(7);
      const args = readArgs();
      expect(args.slice(0, 5)).toEqual([
        'exec',
        'tsx',
        'packages/copy/cli.ts',
        'check',
        '--diff-base',
      ]);
      expect(args).toContain(name);
      expect(existsSync(join(repository, 'SHOULD_NOT_EXIST_COPY'))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(repository, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('passes hostile filenames to server-boundary lint literally and propagates its exit', () => {
    const name = 'apps/web/lib/pwned$(touch SHOULD_NOT_EXIST_LINT).ts';
    const repository = makeRepo([name]);
    const bin = mkdtempSync(join(tmpdir(), 'ci-argv-bin-'));
    const readArgs = stubPnpm(bin, '7');
    try {
      vi.stubEnv('GITHUB_EVENT_NAME', 'push');
      vi.stubEnv('TURBO_SCM_BASE', '');
      const result = runEslintServerBoundaries(repository);
      expect(result.code, result.output).toBe(7);
      const args = readArgs();
      expect(args.slice(0, 3)).toEqual([
        '--filter=@jovie/web',
        'run',
        'lint:server-boundaries',
      ]);
      expect(args).toContain(name);
      expect(existsSync(join(repository, 'SHOULD_NOT_EXIST_LINT'))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(repository, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  });
});
