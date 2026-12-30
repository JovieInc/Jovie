import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { assertLocal, localUrl } from './dev-emulate.mjs';

const { test } = process.env.VITEST
  ? await import('vitest')
  : await import('node:test');
const root = resolve(import.meta.dirname, '../../..');

test('refuses deployed and non-development environments before starting services', () => {
  assertLocal({});
  for (const env of [
    { VERCEL: '' },
    { VERCEL: '1' },
    { VERCEL_ENV: 'preview' },
    { VERCEL_ENV: 'production' },
    { VERCEL_TARGET_ENV: 'staging' },
    { NODE_ENV: 'production' },
    { APP_ENV: 'staging' },
  ]) {
    assert.throws(() => assertLocal(env), /local development/);
  }
});

test('only explicit local emulator endpoints are accepted', () => {
  for (const url of [
    'https://api.stripe.com',
    'http://localhost.attacker.test:8000',
    'http://127.0.0.1@other.test:1234',
    'http://localhost',
    'http://0.0.0.0:8080',
  ]) {
    assert.throws(() => localUrl(url));
  }
  assert.equal(localUrl('http://127.0.0.1:5000').port, '5000');
});

test('cloud Run and pnpm dev choose emulation, while configured sessions keep the original command', t => {
  const dir = mkdtempSync(join(tmpdir(), 'jovie-dev-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  if (process.env.VITEST) t.onTestFinished(cleanup);
  else t.after(cleanup);
  writeFileSync(join(dir, 'pnpm'), '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
  writeFileSync(join(dir, 'doppler'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  function command(args, env) {
    const result = spawnSync('bash', args, {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: dir + ':/usr/bin:/bin', HOME: dir, ...env },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  const run = ['scripts/codex-setup.sh', '--run', 'run', 'dev:web:local'];
  assert.equal(
    command(run, { CODEX_CAAS_SESSION_ID: 'fixture' }),
    'dev:emulate'
  );
  assert.equal(command(run, { JOVIE_CODEX_SECRET_FREE: '1' }), 'dev:emulate');
  assert.equal(command(run, {}), 'run dev:web:local');
  assert.equal(
    command(run, { CODEX_ENVIRONMENT_ID: 'fixture', DOPPLER_TOKEN: 'fixture' }),
    'run dev:web:local'
  );
  assert.equal(
    command(['scripts/dev-web-fast.sh'], {
      CLAUDE_CODE_REMOTE: 'true',
      npm_lifecycle_event: 'dev',
    }),
    'dev:emulate'
  );
});
