import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluateRepoHygiene } from '../../../scripts/repo-hygiene-guard.mjs';

const checker = fileURLToPath(new URL('check-artifact.mjs', import.meta.url));
const builtDist = new URL('../dist/', import.meta.url);

test('the artifact contract rejects missing, corrupt, and wrong-sized icons', t => {
  const dist = mkdtempSync(join(tmpdir(), 'jovie-extension-icons-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  cpSync(builtDist, dist, { recursive: true });
  const check = () =>
    spawnSync(process.execPath, [checker, dist], { encoding: 'utf8' });
  const icon = join(dist, 'icons/icon-48.png');

  rmSync(icon);
  const missing = check();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOENT.*icon-48\.png/);

  writeFileSync(icon, Buffer.from('89504e470d0a1a0a', 'hex'));
  const corrupt = check();
  assert.equal(corrupt.status, 1);
  assert.match(corrupt.stderr, /icon-48\.png is not a valid PNG/);

  cpSync(join(dist, 'icons/icon-16.png'), icon);
  const wrongSize = check();
  assert.equal(wrongSize.status, 1);
  assert.match(wrongSize.stderr, /icon-48\.png must be 48×48px/);
});

test('repository hygiene allows only the three Chrome extension icon binaries', () => {
  const allowed = [
    'apps/extension/public/icons/icon-16.png',
    'apps/extension/public/icons/icon-48.png',
    'apps/extension/public/icons/icon-128.png',
  ];
  const blocked = [
    'apps/extension/public/icons/icon-32.png',
    'apps/extension/public/icons/icon-16.PNG',
    'apps/extension/public/icons/icon-16.webp',
    'apps/extension/public/icons/other/icon-48.png',
    'apps/extension/public/icon-128.png',
    'apps/extension/release/dogfood.zip',
  ];

  assert.deepEqual(
    evaluateRepoHygiene({ addedPaths: [...allowed, ...blocked] }).errors,
    blocked.map(
      path => `${path}: binary addition is outside the allowlisted asset paths`
    )
  );
});
