import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { assertLocal, localUrl, proPrice } from './dev-emulate.mjs';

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

test('Pro seed follows the supplied offer and the product created for this run', async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    requests.push([req.url, Object.fromEntries(new URLSearchParams(data))]);
    res.end(
      JSON.stringify({
        id: req.url === '/v1/products' ? 'prod_local' : 'price_local',
      })
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const kit = {
    env: { STRIPE_SECRET_KEY: 'fixture' },
    url: () => 'http://127.0.0.1:' + server.address().port,
  };
  const pro = {
    displayName: 'Fixture',
    amountCents: 1234,
    interval: 'year',
    intervalCount: 2,
  };
  assert.equal(
    await proPrice(kit, { currency: 'eur', plans: { pro } }),
    'price_local'
  );
  assert.deepEqual(requests, [
    ['/v1/products', { name: 'Fixture' }],
    [
      '/v1/prices',
      {
        product: 'prod_local',
        currency: 'eur',
        unit_amount: '1234',
        'recurring[interval]': 'year',
        'recurring[interval_count]': '2',
      },
    ],
  ]);
});

test('cloud Run and pnpm dev choose emulation, while configured sessions keep the original command', t => {
  const dir = mkdtempSync(join(tmpdir(), 'jovie-dev-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
