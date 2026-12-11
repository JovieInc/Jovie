import { describe, expect, it } from 'vitest';
import {
  classifyOutcome,
  classifySuite,
  envLeaksCredentials,
  firstMeaningfulLine,
  isEnvironmentSensitive,
  isNetworkDependent,
  NETWORK_SKIP_REASON,
  resolveSandboxGit,
  sandboxAEnv,
  selectParitySuites,
  summarizeSandboxA,
} from '../preflight-parity.mjs';

// Pure-function fixtures: these paths are never touched, so they are spelled
// as the sandbox would spell them rather than as a real temporary directory.
//
// This file names a database variable in its fixtures, so a runner-parity run
// skips it with "reaches a live service". That skip is the conservative scan
// working as designed: it reads source, cannot tell a fixture from a call, and
// reports what it cannot judge instead of running it.
const paths = {
  home: '/sandbox/home',
  configHome: '/sandbox/home/.config',
  gitConfig: '/sandbox/home/.gitconfig',
};

describe('runner-parity selection', () => {
  it('selects only suites that can observe the host environment', () => {
    const sources = {
      'scripts/a.test.mjs':
        "import { execFileSync } from 'node:child_process';",
      'scripts/b.test.mjs': 'const x = 1; export default x;',
      'scripts/c.test.mjs': 'const home = process.env.HOME;',
      'scripts/d.test.mjs': "spawnSync('git', ['commit']);",
    };
    const { selected, skipped } = selectParitySuites(Object.keys(sources), {
      readFile: file => sources[file],
    });
    expect(selected.map(row => row.file)).toEqual([
      'scripts/a.test.mjs',
      'scripts/c.test.mjs',
      'scripts/d.test.mjs',
    ]);
    expect(skipped).toEqual([]);
  });

  it('reports the suite bound instead of silently dropping work', () => {
    const source = "spawnSync('git', ['status']);";
    const files = [
      'scripts/1.test.mjs',
      'scripts/2.test.mjs',
      'scripts/3.test.mjs',
    ];
    const { selected, skipped } = selectParitySuites(files, {
      readFile: () => source,
      maxSuites: 2,
    });
    expect(selected).toHaveLength(2);
    expect(skipped).toEqual([
      {
        file: 'scripts/3.test.mjs',
        reason: 'beyond PREFLIGHT_PARITY_MAX_SUITES=2',
      },
    ]);
  });

  it('skips a suite it has no bounded runner for, with the reason', () => {
    const { selected, skipped } = selectParitySuites(['scripts/x.spec.rb'], {
      readFile: () => "system('git status')",
    });
    expect(selected).toEqual([]);
    expect(skipped).toEqual([
      {
        file: 'scripts/x.spec.rb',
        reason: 'runner unknown for this suite kind',
      },
    ]);
  });

  it('skips a suite unreadable at this head rather than failing the run', () => {
    const { skipped } = selectParitySuites(['scripts/gone.test.mjs'], {
      readFile: () => {
        throw new Error('ENOENT');
      },
    });
    expect(skipped).toEqual([
      { file: 'scripts/gone.test.mjs', reason: 'unreadable at this head' },
    ]);
  });

  it('routes each suite kind to the runner CI uses', () => {
    expect(
      classifySuite('scripts/merge-queue-green-enroll.test.mjs').kind
    ).toBe('node');
    expect(
      classifySuite(
        'scripts/lib/__tests__/x.test.mjs',
        "import { test } from 'vitest';"
      )
    ).toEqual({
      kind: 'vitest',
      command: 'pnpm',
      args: ['exec', 'vitest', 'run', 'scripts/lib/__tests__/x.test.mjs'],
    });
    expect(classifySuite('apps/web/tests/unit/x.test.ts')).toEqual({
      kind: 'vitest',
      command: 'pnpm',
      args: [
        'exec',
        'vitest',
        'run',
        '--config=vitest.config.mts',
        'tests/unit/x.test.ts',
      ],
      cwd: 'apps/web',
    });
    expect(classifySuite('scripts/tests/test_hud.py')).toEqual({
      kind: 'skipped',
      reason:
        'python suite runs against the CI-pinned dependencies, not this host',
    });
  });
});

describe('sandbox A environment', () => {
  it('drops host identity, host git config and credentials instead of overriding them', () => {
    const env = sandboxAEnv(
      {
        PATH: '/usr/bin',
        HOME: '/root',
        EMAIL: 'host@example.com',
        GIT_AUTHOR_NAME: 'Host',
        GIT_COMMITTER_EMAIL: 'host@example.com',
        GIT_CONFIG_GLOBAL: '/root/.gitconfig',
        GH_TOKEN: 'secret',
        OPENAI_API_KEY: 'secret',
        DATABASE_URL: 'a connection string the host would hold',
        DOPPLER_TOKEN: 'secret',
      },
      paths
    );
    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe(paths.home);
    expect(env.XDG_CONFIG_HOME).toBe(paths.configHome);
    expect(env.GIT_CONFIG_GLOBAL).toBe(paths.gitConfig);
    expect(env.GIT_CONFIG_SYSTEM).toBe('/dev/null');
    expect(env.GIT_TERMINAL_PROMPT).toBe('0');
    expect(env.GIT_CONFIG_KEY_0).toBe('user.useConfigOnly');
    expect(env.GIT_CONFIG_VALUE_0).toBe('true');
    for (const dropped of [
      'EMAIL',
      'GIT_AUTHOR_NAME',
      'GIT_COMMITTER_EMAIL',
      'GH_TOKEN',
      'OPENAI_API_KEY',
      'DATABASE_URL',
      'DOPPLER_TOKEN',
    ])
      expect(env).not.toHaveProperty(dropped);
  });
});

describe('runner-parity reporting', () => {
  it('treats a failure verdict as the only reason to exit non-zero', () => {
    expect(classifyOutcome({ code: 0, output: 'ok' }).outcome).toBe('passed');
    expect(
      classifyOutcome({
        code: 1,
        output: 'fatal: empty ident name <x@y> not allowed',
      })
    ).toEqual({
      outcome: 'failed',
      firstLine: 'fatal: empty ident name <x@y> not allowed',
    });
    expect(
      classifyOutcome({ code: 1, output: 'Error: DATABASE_URL is not set' })
    ).toEqual({ outcome: 'skipped', reason: 'needs host credentials' });
    expect(
      classifyOutcome({ code: null, timedOut: true, timeoutMs: 120000 })
    ).toEqual({
      outcome: 'skipped',
      reason: 'exceeded PREFLIGHT_PARITY_TIMEOUT_MS=120000',
    });
  });

  it('never counts a skip as a pass and never banners a mostly-skipped run', () => {
    const summary = summarizeSandboxA([
      { file: 'a.test.mjs', outcome: 'passed' },
      {
        file: 'b.test.mjs',
        outcome: 'skipped',
        reason: 'needs host credentials',
      },
      {
        file: 'c.test.mjs',
        outcome: 'skipped',
        reason: 'unreadable at this head',
      },
    ]);
    expect(summary.lines[0]).toBe(
      'runner-parity: sandbox A (no git identity) passed 1 of 3 selected'
    );
    expect(summary.lines).toContain(
      'runner-parity: sandbox A (no git identity) parity not established (skipped 2 of 3)'
    );
    expect(summary.exitCode).toBe(0);
    expect(summary.parityEstablished).toBe(false);
  });

  it('fails the sandbox and names the first failing suite', () => {
    const summary = summarizeSandboxA([
      { file: 'a.test.mjs', outcome: 'passed' },
      {
        file: 'b.test.mjs',
        outcome: 'failed',
        firstLine: 'Author identity unknown',
      },
    ]);
    expect(summary.exitCode).toBe(1);
    expect(summary.lines[0]).toBe(
      'runner-parity: sandbox A (no git identity) FAILED 2 of 2 selected'
    );
    expect(summary.lines[1]).toBe('  b.test.mjs -> Author identity unknown');
  });

  it('reads a failure first line out of test-runner noise', () => {
    expect(
      firstMeaningfulLine(
        [
          '✖ something (1ms)',
          '  AssertionError: expected 1',
          'ℹ pass 0',
          '  at TestContext.<anonymous> (file:///x.test.mjs:1:1)',
        ].join('\n')
      )
    ).toBe('AssertionError: expected 1');
  });

  it('reports an empty selection as skipped rather than green', () => {
    const summary = summarizeSandboxA([]);
    expect(summary.lines[0]).toBe(
      'runner-parity: sandbox A (no git identity) SKIPPED (0 selected)'
    );
    expect(summary.exitCode).toBe(0);
  });
});

describe('sandbox A is not a security sandbox', () => {
  it('keeps only the variables a process needs to start', () => {
    const env = sandboxAEnv(
      {
        PATH: '/usr/bin',
        TZ: 'UTC',
        EDITOR: 'vim',
        npm_config_registry: 'https://example.test',
        SOME_HOST_FLAG: '1',
      },
      paths
    );
    expect(env.PATH).toBe('/usr/bin');
    expect(env.TZ).toBe('UTC');
    expect(
      sandboxAEnv({ PATH: '/usr/bin' }, { ...paths, bin: '/sandbox/bin' }).PATH
    ).toBe('/sandbox/bin:/usr/bin');
    expect(sandboxAEnv({}, { ...paths, bin: '/sandbox/bin' }).PATH).toBe(
      '/sandbox/bin'
    );
    for (const dropped of ['EDITOR', 'npm_config_registry', 'SOME_HOST_FLAG'])
      expect(env).not.toHaveProperty(dropped);
  });

  it('catches a credential that survived the allowlist', () => {
    expect(
      envLeaksCredentials(sandboxAEnv({ PATH: '/usr/bin' }, paths))
    ).toEqual([]);
    expect(
      envLeaksCredentials({
        PATH: '/usr/bin',
        GITHUB_TOKEN: 'x',
        AWS_REGION: 'x',
      })
    ).toEqual(['AWS_REGION', 'GITHUB_TOKEN']);
  });

  it('skips a suite that reaches a live service instead of running it here', () => {
    const sources = {
      'scripts/live.test.mjs':
        "const url = process.env.DATABASE_URL; execFileSync('git', ['status']);",
      'scripts/api.test.mjs':
        "await fetch('http://127.0.0.1:9/probe'); spawnSync('git');",
    };
    const { selected, skipped } = selectParitySuites(Object.keys(sources), {
      readFile: file => sources[file],
    });
    expect(selected).toEqual([]);
    expect(skipped.map(row => row.reason)).toEqual([
      NETWORK_SKIP_REASON,
      NETWORK_SKIP_REASON,
    ]);
    expect(isNetworkDependent('spawnSync("git", ["commit"])')).toBe(false);
  });

  it('names the trust decision when a host git cannot be sandboxed', () => {
    const wrapperOnly = resolveSandboxGit({
      path: '/usr/bin',
      isWrapper: file => file === '/usr/bin/git',
      existsSync: file => file === '/usr/bin/git',
    });
    expect(wrapperOnly.ok).toBe(false);
    expect(wrapperOnly.reason).toContain('no binary sibling');

    const scriptedSibling = resolveSandboxGit({
      path: '/usr/bin',
      isWrapper: file => file === '/usr/bin/git',
      isTrustedBinary: () => ({
        ok: false,
        reason: '/usr/bin/git.real is not a compiled binary',
      }),
      existsSync: () => true,
    });
    expect(scriptedSibling).toEqual({
      ok: false,
      wrapper: true,
      real: '/usr/bin/git.real',
      reason: '/usr/bin/git.real is not a compiled binary',
    });

    const trusted = resolveSandboxGit({
      path: '/usr/bin',
      isWrapper: file => file === '/usr/bin/git',
      isTrustedBinary: () => ({ ok: true }),
      existsSync: () => true,
    });
    expect(trusted).toEqual({
      ok: true,
      wrapper: true,
      real: '/usr/bin/git.real',
    });

    expect(
      resolveSandboxGit({ path: '/nowhere', existsSync: () => false })
    ).toEqual({
      ok: false,
      wrapper: false,
      real: 'git',
      reason: 'no git executable on PATH',
    });
  });
});

describe('environment sensitivity scan', () => {
  it('ignores a suite that only compares values', () => {
    expect(isEnvironmentSensitive('expect(add(1, 2)).toBe(3)')).toBe(false);
    expect(isEnvironmentSensitive('const git = spawnSync;')).toBe(true);
    expect(isEnvironmentSensitive('')).toBe(false);
  });
});
