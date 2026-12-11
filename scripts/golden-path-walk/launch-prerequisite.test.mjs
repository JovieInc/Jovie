import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const walk = fileURLToPath(new URL('./walk.mjs', import.meta.url));
const disabled =
  'Launch walk disabled: invite delivery and independent withdrawal are not available.\n';

test('rejects unsupported walks before opening browser, DB or artifacts', t => {
  const root = mkdtempSync(join(tmpdir(), 'jovie-walk-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, 'artifacts');
  for (const { env, error } of [
    { env: { FLOW: './flow-launch.mjs' }, error: disabled },
    { env: { LAUNCH_CUSTODY: 'exclusive-operator' }, error: disabled },
    { env: { HANDLE: ' JOVIE-SYNTHETIC-LAUNCH ' }, error: disabled },
    {
      env: { REPLY1: 'jovie-synthetic-launch', HANDLE: 'other' },
      error: disabled,
    },
    {
      env: { EMAIL: 'private@example.invalid' },
      error: 'Walk refused: not a supported canary identity.\n',
    },
    {
      env: { FLOW: './missing-private-flow.mjs' },
      error: 'Walk refused: flow could not be loaded.\n',
    },
  ]) {
    const result = spawnSync(
      process.execPath,
      ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', walk],
      {
        env: {
          ...env,
          PW_BASE: 'invalid-require-base',
          OUT: out,
          ORIGIN: 'http://127.0.0.1:1',
          DATABASE_URL: 'invalid',
        },
        encoding: 'utf8',
        timeout: 5_000,
      }
    );
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, error);
    assert.equal(existsSync(out), false);
  }
});
