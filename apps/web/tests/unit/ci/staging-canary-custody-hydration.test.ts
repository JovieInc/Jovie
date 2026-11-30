import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load as parseYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from '../../../../../scripts/lib/__tests__/ci-workflow-shell-source.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const helperPaths = [
  'apps/web/scripts/run-staging-canary.ts',
  'apps/web/lib/startup/db-host-guard.ts',
] as const;
const fakeToken = 'fixture-canary-read-token';

function hydrationScript() {
  const workflow = parseYaml(
    readCiWorkflowShellSource(
      join(repoRoot, '.github/workflows/postdeploy-probes.yml')
    )
  ) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
  };
  const script = workflow.jobs['auth-smoke']?.steps.find(
    step => step.name === 'Materialize trusted staging canary custody'
  )?.run;
  if (!script) throw new Error('Trusted custody materialization is missing');
  return script;
}

function createFixture(missingGuard = false) {
  const root = mkdtempSync(join(tmpdir(), 'canary-custody-hydration-'));
  const seed = join(root, 'seed');
  const origin = join(root, 'origin.git');
  const work = join(root, 'product');
  const globalConfig = join(root, 'gitconfig');
  mkdirSync(seed);
  writeFileSync(globalConfig, '');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Custody fixture',
    GIT_AUTHOR_EMAIL: 'custody@example.test',
    GIT_COMMITTER_NAME: 'Custody fixture',
    GIT_COMMITTER_EMAIL: 'custody@example.test',
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  };
  const rawGit = (cwd: string, ...args: string[]) =>
    spawnSync('git', args, {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 10_000,
    });
  const git = (cwd: string, ...args: string[]) => {
    const result = rawGit(cwd, ...args);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    return result.stdout.trim();
  };
  git(root, 'init', '--bare', '--quiet', origin);
  git(seed, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(join(seed, 'product.txt'), 'older served product\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '--quiet', '-m', 'Older product');
  const productSha = git(seed, 'rev-parse', 'HEAD');
  git(seed, 'remote', 'add', 'origin', origin);
  git(seed, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
  git(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  git(root, 'clone', '--quiet', '--depth=1', pathToFileURL(origin).href, work);

  const expectedHelpers = new Map<string, string>();
  for (const path of helperPaths) {
    if (missingGuard && path === helperPaths[1]) continue;
    const contents = readFileSync(join(repoRoot, path), 'utf8');
    expectedHelpers.set(path, contents);
    mkdirSync(dirname(join(seed, path)), { recursive: true });
    writeFileSync(join(seed, path), contents);
  }
  writeFileSync(join(seed, 'product.txt'), 'newer workflow product\n');
  writeFileSync(join(seed, 'unrelated.txt'), 'never materialize this file\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '--quiet', '-m', 'New trusted custody helper');
  const trustedSha = git(seed, 'rev-parse', 'HEAD');
  git(seed, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main');
  writeFileSync(join(work, 'staged.txt'), 'preserve this staged change\n');
  git(work, 'add', 'staged.txt');
  writeFileSync(join(work, '.git/FETCH_HEAD'), productSha + '\t\tpreserved\n');
  return {
    root,
    work,
    env,
    globalConfig,
    productSha,
    trustedSha,
    expectedHelpers,
    git,
    rawGit,
  };
}

function materialize(
  fixture: ReturnType<typeof createFixture>,
  trustedSha = fixture.trustedSha
) {
  // Run the actual workflow shell, then inspect its credential boundary in
  // that same shell. The file-only origin cannot send even the fake token.
  const script =
    hydrationScript() +
    '\nif [[ -v GH_TOKEN || -v canary_git_auth || -v GIT_CONFIG_COUNT || -v GIT_CONFIG_KEY_0 || -v GIT_CONFIG_VALUE_0 ]]; then\n' +
    '  echo "Credential material survived helper hydration" >&2\n' +
    '  exit 91\nfi\n';
  return spawnSync(
    'bash',
    ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script],
    {
      cwd: fixture.work,
      env: {
        ...fixture.env,
        GH_TOKEN: fakeToken,
        TRUSTED_WORKFLOW_SHA: trustedSha,
        GITHUB_WORKSPACE: fixture.work,
      },
      encoding: 'utf8',
      timeout: 10_000,
    }
  );
}

describe('trusted canary custody hydration', () => {
  it('fetches absent trusted helpers while preserving the older product checkout and Git credentials', () => {
    const fixture = createFixture();
    try {
      const { work, git, rawGit, trustedSha } = fixture;
      expect(git(work, 'rev-parse', '--is-shallow-repository')).toBe('true');
      expect(rawGit(work, 'cat-file', '-e', trustedSha).status).not.toBe(0);
      const beforeIndex = readFileSync(join(work, '.git/index'));
      const beforeConfig = readFileSync(join(work, '.git/config'), 'utf8');
      const beforeFetchHead = readFileSync(join(work, '.git/FETCH_HEAD'));
      const result = materialize(fixture);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(git(work, 'rev-parse', 'HEAD')).toBe(fixture.productSha);
      expect(
        rawGit(work, 'cat-file', '-e', trustedSha + '^{commit}').status
      ).toBe(0);
      expect(readFileSync(join(work, '.git/index'))).toEqual(beforeIndex);
      expect(readFileSync(join(work, '.git/config'), 'utf8')).toBe(
        beforeConfig
      );
      expect(readFileSync(join(work, '.git/FETCH_HEAD'))).toEqual(
        beforeFetchHead
      );
      expect(readFileSync(join(work, 'product.txt'), 'utf8')).toBe(
        'older served product\n'
      );
      expect(readFileSync(fixture.globalConfig, 'utf8')).toBe('');
      expect(existsSync(join(work, '.git-credentials'))).toBe(false);
      const custody = join(work, '.canary-custody');
      const files = readdirSync(custody, { recursive: true, encoding: 'utf8' })
        .filter(path => statSync(join(custody, path)).isFile())
        .sort();
      expect(files).toEqual([...helperPaths].sort());
      for (const [path, contents] of fixture.expectedHelpers) {
        expect(readFileSync(join(custody, path), 'utf8')).toBe(contents);
      }
      expect(result.stdout + result.stderr).not.toContain(fakeToken);
      expect(result.stdout + result.stderr).not.toContain(
        Buffer.from('x-access-token:' + fakeToken).toString('base64')
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('rejects a mutable ref before fetching or writing any helper', () => {
    const fixture = createFixture();
    try {
      const result = materialize(fixture, 'main');
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).toContain(
        'requires the exact trusted workflow commit'
      );
      expect(
        fixture.rawGit(fixture.work, 'cat-file', '-e', fixture.trustedSha)
          .status
      ).not.toBe(0);
      expect(existsSync(join(fixture.work, '.canary-custody'))).toBe(false);
      expect(fixture.git(fixture.work, 'rev-parse', 'HEAD')).toBe(
        fixture.productSha
      );
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('fails when the trusted snapshot lacks a required helper', () => {
    const fixture = createFixture(true);
    try {
      const beforeIndex = readFileSync(join(fixture.work, '.git/index'));
      const result = materialize(fixture);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(helperPaths[1]);
      expect(fixture.git(fixture.work, 'rev-parse', 'HEAD')).toBe(
        fixture.productSha
      );
      expect(readFileSync(join(fixture.work, '.git/index'))).toEqual(
        beforeIndex
      );
      expect(readFileSync(fixture.globalConfig, 'utf8')).toBe('');
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});
