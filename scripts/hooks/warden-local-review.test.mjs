import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  isolatedHookRepo,
  localHookChildEnv,
  localHookTestsMissingCiIsolation,
  wardenHookSpawnsWithoutCwd,
} from './local-hook-child-env.mjs';
import { structuredResult } from './warden-review-fixture.mjs';

const repoRoot = resolve(import.meta.dirname, '..', '..');
const script = resolve(repoRoot, 'scripts/hooks/warden-local-review.sh');
const ladder = JSON.parse(
  readFileSync(resolve(repoRoot, 'scripts/gate-ladder/ladder.json'), 'utf8')
);

const temporaryDirectories = [];

function makeWardenStub({ exitCode = 0, marker = null } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'jovie-warden-stub-'));
  temporaryDirectories.push(directory);
  const bin = join(directory, 'bin');
  const wardenPath = join(bin, 'warden');
  mkdirSync(bin, { recursive: true });
  const lines = ['#!/bin/sh'];
  if (marker) {
    lines.push(
      `for arg in "$@"; do printf '%s\\n' "$arg" >> "${marker}"; done`,
      `echo invoked >> "${marker}"`
    );
  }
  if (exitCode !== 0) lines.push(`exit ${exitCode}`);
  writeFileSync(wardenPath, `${lines.join('\n')}\n`);
  chmodSync(wardenPath, 0o755);
  return { bin, wardenPath };
}

// An unsigned JWT-shaped test value; only its exp claim is read.
function fakeOidc(expSeconds) {
  const part = value =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: expSeconds })}.test-not-real`;
}

// A configured developer machine: a Token Pass credential present, no ambient
// Vercel token or env file, triage off so the stub is reached regardless of
// what is staged, push review opted in, and an isolated cache dir for the pi
// models file.
function configuredEnv(extraEnv = {}) {
  const cache = mkdtempSync(join(tmpdir(), 'jovie-warden-cache-'));
  temporaryDirectories.push(cache);
  return {
    WARDEN_AI_GATEWAY_API_KEY: 'test-key-not-real',
    WARDEN_ANTHROPIC_API_KEY: '',
    VERCEL_OIDC_TOKEN: '',
    AI_GATEWAY_API_KEY: '',
    WARDEN_VERCEL_ENV_FILE: join(cache, 'missing.env.local'),
    WARDEN_VERCEL_REFRESH: 'off',
    WARDEN_TRIAGE: 'off',
    WARDEN_PUSH_REVIEW: 'on',
    XDG_CACHE_HOME: cache,
    WARDEN_OBSERVATION_DIR: join(cache, 'observations'),
    ...extraEnv,
  };
}

function runHook(mode, extraPath = '', extraEnv = {}) {
  // Existing staged cases opt in. Unset is the new default and is tested apart.
  const env = {
    ...configuredEnv(extraEnv),
    ...(mode === 'staged' && !Object.hasOwn(extraEnv, 'WARDEN_LOCAL_REVIEW')
      ? { WARDEN_LOCAL_REVIEW: 'warn' }
      : {}),
  };
  return spawnSync('bash', [script, mode], {
    cwd: isolatedHookRepo(temporaryDirectories),
    encoding: 'utf8',
    env: localHookChildEnv(env, extraPath),
  });
}

function makeStub(name, body) {
  const directory = mkdtempSync(join(tmpdir(), `jovie-${name}-stub-`));
  temporaryDirectories.push(directory);
  const path = join(directory, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('warden-local-review.sh', () => {
  it('is registered as an advisory (non-hard-block) ladder rung with no PR leg', () => {
    const rung = ladder.rungs.find(entry => entry.id === 'warden-local-review');
    assert.ok(rung, 'warden-local-review rung exists in ladder.json');
    assert.equal(rung.hardBlock, false);
    assert.equal(rung.pr, null);
    assert.match(rung.preCommit.web, /warden-local-review\.sh staged/);
    assert.match(rung.prePush.web, /warden-local-review\.sh branch/);
  });

  it('is invoked by both husky hooks', () => {
    assert.match(
      readFileSync(resolve(repoRoot, '.husky/pre-commit'), 'utf8'),
      /bash scripts\/hooks\/warden-local-review\.sh staged/
    );
    assert.match(
      readFileSync(resolve(repoRoot, '.husky/pre-push'), 'utf8'),
      /bash scripts\/hooks\/warden-local-review\.sh branch/
    );
  });

  it('falls back to the pinned Warden through npm when warden is not on PATH', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-npm-'));
    temporaryDirectories.push(logDir);
    const log = join(logDir, 'args');
    const bin = makeStub(
      'npm',
      `for arg in "$@"; do printf '%s\\n' "$arg" >> "${log}"; done\nprintf 'PI=%s\\n' "$PI_CODING_AGENT_DIR" >> "${log}"`
    );
    symlinkSync(process.execPath, join(bin, 'node'));
    // Only the stub npm and system tools; a real warden must not shadow it.
    const result = spawnSync('bash', [script, 'staged'], {
      cwd: isolatedHookRepo(temporaryDirectories),
      encoding: 'utf8',
      env: {
        ...localHookChildEnv(
          configuredEnv({ WARDEN_LOCAL_REVIEW: 'warn' }),
          bin
        ),
        PATH: `${bin}:/usr/bin:/bin`,
      },
    });
    assert.equal(result.status, 0);
    const recorded = readFileSync(log, 'utf8');
    assert.match(
      recorded,
      /^exec\n--yes\n--package=@sentry\/warden@\d+\.\d+\.\d+\n--\nwarden\n--staged\n/
    );
    const agentDir = recorded.match(/^PI=(.+)$/m)?.[1];
    assert.ok(agentDir, 'PI_CODING_AGENT_DIR exported');
    const models = JSON.parse(
      readFileSync(join(agentDir, 'models.json'), 'utf8')
    );
    assert.ok(
      models.providers.anthropic.models.some(
        model => model.id === 'claude-haiku-5-5'
      )
    );
  });

  it('exits 0 with a warning when Node is unavailable', () => {
    const bin = mkdtempSync(join(tmpdir(), 'jovie-warden-bare-'));
    temporaryDirectories.push(bin);
    const dirname = spawnSync('bash', ['-c', 'command -v dirname'], {
      encoding: 'utf8',
    }).stdout.trim();
    symlinkSync(dirname, join(bin, 'dirname'));
    const bash = spawnSync('bash', ['-c', 'command -v bash'], {
      encoding: 'utf8',
    }).stdout.trim();
    const result = spawnSync(bash, [script, 'staged'], {
      cwd: isolatedHookRepo(temporaryDirectories),
      encoding: 'utf8',
      env: { ...localHookChildEnv(configuredEnv(), bin), PATH: bin },
    });
    assert.equal(result.status, 0);
    assert.match(result.stderr, /Node unavailable/);
  });

  it('skips with a setup pointer when no credential is configured', () => {
    const { bin } = makeWardenStub({ exitCode: 1 });
    const result = runHook('staged', bin, { WARDEN_AI_GATEWAY_API_KEY: '' });
    assert.equal(result.status, 0);
    assert.match(result.stderr, /no Token Pass credential/);
    assert.match(result.stderr, /signed-in Vercel CLI/);
    assert.match(result.stderr, /docs\/PR_FLOW\.md/);
    assert.doesNotMatch(result.stderr, /NOT blocked/);
  });

  it('reads the Vercel OIDC token from the pulled env file', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-oidc-'));
    temporaryDirectories.push(logDir);
    const envFile = join(logDir, '.env.local');
    const token = fakeOidc(Math.floor(Date.now() / 1000) + 3600);
    writeFileSync(envFile, `OTHER=1\nVERCEL_OIDC_TOKEN="${token}"\n`);
    const bin = makeStub(
      'warden',
      `printf '%s' "$AI_GATEWAY_API_KEY" > "${join(logDir, 'key')}"`
    );
    const result = runHook('staged', bin, {
      WARDEN_AI_GATEWAY_API_KEY: '',
      WARDEN_VERCEL_ENV_FILE: envFile,
      AI_GATEWAY_API_KEY: 'inherited-must-not-win',
    });
    assert.equal(result.status, 0);
    assert.equal(readFileSync(join(logDir, 'key'), 'utf8'), token);
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(token));
  });

  it('fetches and caches a fresh OIDC token through a signed-in Vercel CLI', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-refresh-'));
    temporaryDirectories.push(logDir);
    const token = fakeOidc(Math.floor(Date.now() / 1000) + 3600);
    const bin = makeStub(
      'warden',
      `printf '%s' "$AI_GATEWAY_API_KEY" > "${join(logDir, 'key')}"`
    );
    writeFileSync(
      join(bin, 'vercel'),
      `#!/bin/sh\nprintf '%s %s\\n' "$VERCEL_PROJECT_ID" "$*" >> "${join(logDir, 'calls')}"\nprintf 'VERCEL_OIDC_TOKEN="${token}"\\n' > "$3"\n`
    );
    chmodSync(join(bin, 'vercel'), 0o755);
    const env = configuredEnv({
      WARDEN_AI_GATEWAY_API_KEY: '',
      WARDEN_VERCEL_REFRESH: 'on',
      WARDEN_LOCAL_REVIEW: 'warn',
    });
    const cwd = isolatedHookRepo(temporaryDirectories);
    const run = () =>
      spawnSync('bash', [script, 'staged'], {
        cwd,
        encoding: 'utf8',
        env: localHookChildEnv(env, bin),
      });
    assert.equal(run().status, 0);
    assert.equal(readFileSync(join(logDir, 'key'), 'utf8'), token);
    assert.equal(run().status, 0);
    const calls = readFileSync(join(logDir, 'calls'), 'utf8')
      .trim()
      .split('\n');
    assert.equal(calls.length, 1, 'second run reuses the cached token');
    assert.match(
      calls[0],
      /^prj_\S+ env pull \S+ --yes --environment=development$/
    );
  });

  it('ignores an expired Vercel OIDC token and says so', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-expired-'));
    temporaryDirectories.push(logDir);
    const { bin } = makeWardenStub({ marker: join(logDir, 'args') });
    const result = runHook('staged', bin, {
      WARDEN_AI_GATEWAY_API_KEY: '',
      VERCEL_OIDC_TOKEN: fakeOidc(Math.floor(Date.now() / 1000) - 60),
    });
    assert.equal(result.status, 0);
    assert.match(result.stderr, /OIDC token has expired/);
    assert.equal(existsSync(join(logDir, 'args')), false);
  });

  it('falls back to Haiku 5.5 on the Anthropic key without a Token Pass credential', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-fallback-'));
    temporaryDirectories.push(logDir);
    const { bin } = makeWardenStub({ marker: join(logDir, 'args') });
    const result = runHook('staged', bin, {
      WARDEN_AI_GATEWAY_API_KEY: '',
      WARDEN_ANTHROPIC_API_KEY: 'test-key-not-real',
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Falling back to Claude Haiku 5\.5/);
    const recorded = readFileSync(join(logDir, 'args'), 'utf8').split('\n');
    const config = recorded[recorded.indexOf('--config-path') + 1];
    const toml = readFileSync(config, 'utf8');
    assert.doesNotMatch(toml, /glm-5\.3-flash"/);
    assert.equal(
      toml.match(/^model = "anthropic\/claude-haiku-5-5"$/gm)?.length,
      2
    );
  });

  it('skips the pre-push branch review unless WARDEN_PUSH_REVIEW=on', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-push-'));
    temporaryDirectories.push(logDir);
    const { bin } = makeWardenStub({ marker: join(logDir, 'args') });
    const result = runHook('branch', bin, { WARDEN_PUSH_REVIEW: '' });
    assert.equal(result.status, 0);
    assert.equal(existsSync(join(logDir, 'args')), false);
  });

  it('stops before the model when the free first pass skips the diff', () => {
    const repo = mkdtempSync(join(tmpdir(), 'jovie-warden-repo-'));
    temporaryDirectories.push(repo);
    const git = args =>
      spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    git(['init', '-q']);
    writeFileSync(join(repo, 'README.md'), 'docs only\n');
    git(['add', 'README.md']);
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-triage-'));
    temporaryDirectories.push(logDir);
    const { bin } = makeWardenStub({ marker: join(logDir, 'args') });
    const result = spawnSync('bash', [script, 'staged'], {
      cwd: repo,
      encoding: 'utf8',
      env: localHookChildEnv(
        configuredEnv({ WARDEN_TRIAGE: 'on', WARDEN_LOCAL_REVIEW: 'warn' }),
        bin
      ),
    });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /free first pass: only docs/);
    assert.equal(existsSync(join(logDir, 'args')), false);
  });

  it('names the cause when Warden reports an auth failure', () => {
    const bin = makeStub(
      'warden',
      'echo "security-review - FAILED (auth_failed)" >&2\nexit 1'
    );
    const result = runHook('staged', bin);
    assert.equal(result.status, 0);
    assert.match(result.stderr, /auth_failed/);
    assert.match(result.stderr, /AI Gateway may have rejected the gateway key/);
    assert.match(result.stderr, /NOT blocked/);
  });

  it('reports a portable Node timeout without blocking even in strict mode', () => {
    const bin = makeStub('warden', 'sleep 5');
    // A broken GNU timeout must never be called; Node owns the deadline.
    writeFileSync(join(bin, 'timeout'), '#!/bin/sh\nexit 42\n');
    chmodSync(join(bin, 'timeout'), 0o755);
    const result = runHook('staged', bin, {
      WARDEN_TIMEOUT_SECONDS: '0.1',
      WARDEN_LOCAL_REVIEW: 'strict',
    });
    assert.equal(result.status, 0);
    assert.match(result.stderr, /timed out after 0.1s/);
  });

  it('pins GLM 5.3 Flash on Token Pass for both the agent and auxiliary models', () => {
    const toml = readFileSync(resolve(repoRoot, 'warden.toml'), 'utf8');
    assert.match(
      toml,
      /\[defaults\.agent\]\s*\nmodel = "vercel-ai-gateway\/zai\/glm-5\.3-flash"/
    );
    assert.match(
      toml,
      /\[defaults\.auxiliary\]\s*\nmodel = "vercel-ai-gateway\/zai\/glm-5\.3-flash"/
    );
  });

  it('runs warden in branch mode when push review is on, even if the commit hook is unset', () => {
    const marker = join(tmpdir(), `jovie-warden-marker-${process.pid}`);
    try {
      const { bin } = makeWardenStub({ exitCode: 1, marker });
      const result = runHook('branch', bin);
      assert.equal(result.status, 0);
      assert.ok(existsSync(marker), 'stub warden was invoked');
      assert.match(result.stderr, /NOT blocked/);
      assert.match(result.stderr, /must never become a merge gate/);
    } finally {
      rmSync(marker, { force: true });
    }
  });

  it('passes --staged in staged mode', () => {
    const logDir = mkdtempSync(join(tmpdir(), 'jovie-warden-args-'));
    temporaryDirectories.push(logDir);
    const { bin } = makeWardenStub({ marker: join(logDir, 'args') });
    const result = runHook('staged', bin);
    assert.equal(result.status, 0);
    const recorded = readFileSync(join(logDir, 'args'), 'utf8');
    assert.match(recorded, /^--staged\n--json\ninvoked\n/);
  });

  it('still invokes warden when the parent process has CI set', () => {
    const previous = process.env.CI;
    process.env.CI = 'true';
    const marker = join(tmpdir(), `jovie-warden-ci-${process.pid}`);
    try {
      const { bin } = makeWardenStub({ exitCode: 1, marker });
      const result = runHook('branch', bin);
      assert.equal(result.status, 0);
      assert.match(readFileSync(marker, 'utf8'), /invoked/);
      assert.match(result.stderr, /NOT blocked/);
    } finally {
      if (previous === undefined) delete process.env.CI;
      else process.env.CI = previous;
      rmSync(marker, { force: true });
    }
  });

  it('requires every CI-skipping hook test to isolate ambient CI', () => {
    assert.deepEqual(localHookTestsMissingCiIsolation(repoRoot), []);
  });

  it('requires every warden hook test to run outside the live checkout', () => {
    assert.deepEqual(wardenHookSpawnsWithoutCwd(repoRoot), []);
  });

  it('propagates a non-zero warden exit only in strict mode', () => {
    const { bin } = makeWardenStub({ exitCode: 1 });
    const strict = runHook('branch', bin, { WARDEN_LOCAL_REVIEW: 'strict' });
    assert.equal(strict.status, 1);
    const off = runHook('branch', bin, { WARDEN_LOCAL_REVIEW: 'off' });
    assert.equal(off.status, 0);
    assert.doesNotMatch(off.stderr, /warden/i);
  });

  it('exits 0 for an unknown mode and skips cleanly under CI', () => {
    assert.equal(runHook('nonsense').status, 0);
    const inCi = runHook('branch', '', { CI: '1' });
    assert.equal(inCi.status, 0);
  });
});

describe('PATH package policy identity', () => {
  it('never reuses a thin PATH launcher when its distribution or built-in policy can change', () => {
    const directory = mkdtempSync(join(tmpdir(), 'jovie-warden-path-policy-'));
    temporaryDirectories.push(directory);
    const repo = join(directory, 'repo');
    const packageRoot = join(directory, 'package');
    const bin = join(directory, 'bin');
    mkdirSync(repo);
    mkdirSync(bin);
    mkdirSync(join(packageRoot, 'bin'), { recursive: true });
    mkdirSync(join(packageRoot, 'dist', 'cli'), { recursive: true });
    mkdirSync(join(packageRoot, 'src', 'builtin-skills'), { recursive: true });
    writeFileSync(join(packageRoot, 'package.json'), '{"type":"module"}');
    const launcher = join(packageRoot, 'bin', 'warden.js');
    const launcherSource =
      '#!/usr/bin/env node\nimport "../dist/cli/index.mjs";\n';
    writeFileSync(launcher, launcherSource);
    chmodSync(launcher, 0o755);
    symlinkSync(launcher, join(bin, 'warden'));
    const distribution = join(packageRoot, 'dist', 'cli', 'index.mjs');
    const policy = join(packageRoot, 'src', 'builtin-skills', 'code-review.md');
    writeFileSync(
      distribution,
      `process.stdout.write(${JSON.stringify(structuredResult())});`
    );
    writeFileSync(policy, 'policy one');
    const git = args => {
      const result = spawnSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
    };
    git(['init', '-q']);
    writeFileSync(join(repo, 'app.ts'), 'export const value = 1;\n');
    git(['add', 'app.ts']);
    writeFileSync(
      join(repo, 'warden.toml'),
      '[[skills]]\nname = "security-review"\n[[skills]]\nname = "code-review"\n'
    );
    const env = configuredEnv({ WARDEN_LOCAL_REVIEW: 'warn' });
    for (const mutation of ['initial', 'distribution', 'policy']) {
      if (mutation === 'distribution')
        writeFileSync(
          distribution,
          readFileSync(distribution, 'utf8') + '\n// upgraded distribution\n'
        );
      if (mutation === 'policy') writeFileSync(policy, 'policy two');
      const result = spawnSync('bash', [script, 'staged'], {
        cwd: repo,
        encoding: 'utf8',
        env: localHookChildEnv(env, bin),
      });
      assert.equal(result.status, 0);
      assert.doesNotMatch(result.stdout, /reusing completed JSONL/);
      const rows = readFileSync(
        join(env.WARDEN_OBSERVATION_DIR, 'stage-events.ndjson'),
        'utf8'
      )
        .trim()
        .split('\n')
        .map(line => JSON.parse(line));
      const observation = rows.at(-1).observation;
      assert.equal(observation.commandAttempted, true);
      assert.equal(observation.reviewCompleted, true);
      assert.equal(observation.reuseEligible, false);
      assert.match(observation.reuseReason, /PATH/);
      assert.equal(readFileSync(launcher, 'utf8'), launcherSource);
    }
  });
});
