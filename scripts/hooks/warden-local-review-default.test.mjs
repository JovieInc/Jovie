import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  isolatedHookRepo,
  localHookChildEnv,
} from './local-hook-child-env.mjs';

const script = resolve(import.meta.dirname, 'warden-local-review.sh');
const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function run(mode, extra = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'jovie-warden-default-'));
  temporaryDirectories.push(directory);
  const marker = join(directory, 'args');
  const vercelLog = join(directory, 'vercel-calls');
  writeFileSync(
    join(directory, 'warden'),
    `#!/bin/sh\nprintf '%s\\n' "$@" >> "${marker}"\necho invoked >> "${marker}"\n`
  );
  writeFileSync(
    join(directory, 'vercel'),
    `#!/bin/sh\necho called >> "${vercelLog}"\n`
  );
  chmodSync(join(directory, 'warden'), 0o755);
  chmodSync(join(directory, 'vercel'), 0o755);
  const env = localHookChildEnv(
    {
      WARDEN_AI_GATEWAY_API_KEY: 'test-key-not-real',
      WARDEN_ANTHROPIC_API_KEY: '',
      VERCEL_OIDC_TOKEN: '',
      AI_GATEWAY_API_KEY: '',
      WARDEN_VERCEL_ENV_FILE: join(directory, 'missing.env.local'),
      WARDEN_VERCEL_REFRESH: 'on',
      WARDEN_TRIAGE: 'off',
      WARDEN_PUSH_REVIEW: mode === 'branch' ? 'on' : '',
      XDG_CACHE_HOME: directory,
      WARDEN_OBSERVATION_DIR: join(directory, 'observations'),
      ...extra,
    },
    directory
  );
  if (!Object.hasOwn(extra, 'WARDEN_LOCAL_REVIEW'))
    delete env.WARDEN_LOCAL_REVIEW;
  return {
    marker,
    vercelLog,
    result: spawnSync('bash', [script, mode], {
      cwd: isolatedHookRepo(temporaryDirectories),
      encoding: 'utf8',
      env,
    }),
  };
}

describe('warden commit-hook default', () => {
  it('skips an unset or empty commit hook without fetching a token or calling a model', () => {
    for (const value of [undefined, '']) {
      const extra = value === undefined ? {} : { WARDEN_LOCAL_REVIEW: value };
      const { marker, vercelLog, result } = run('staged', {
        ...extra,
        WARDEN_AI_GATEWAY_API_KEY: '',
      });
      assert.equal(result.status, 0);
      assert.equal(existsSync(marker), false);
      assert.equal(existsSync(vercelLog), false);
      assert.doesNotMatch(result.stderr, /warden/i);
      assert.doesNotMatch(result.stdout, /selected for local review/);
    }
  });

  it('still reviews a branch when WARDEN_PUSH_REVIEW=on and the commit hook is unset', () => {
    const { marker, vercelLog, result } = run('branch');
    assert.equal(result.status, 0);
    assert.match(readFileSync(marker, 'utf8'), /invoked/);
    assert.equal(existsSync(vercelLog), false);
  });

  it('turns the commit hook on for warn and strict only', () => {
    for (const value of ['warn', 'strict']) {
      const { marker, result } = run('staged', { WARDEN_LOCAL_REVIEW: value });
      assert.equal(result.status, 0);
      assert.match(readFileSync(marker, 'utf8'), /--staged/);
    }
  });
});
