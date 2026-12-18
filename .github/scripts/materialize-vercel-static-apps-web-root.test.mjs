import assert from 'node:assert/strict';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import {
  materializeStatic,
  resolveWebAssetLayout,
} from './materialize-vercel-static.mjs';

test('resolveWebAssetLayout uses monorepo paths when apps/web exists', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-layout-'));
  try {
    mkdirSync(resolve(root, 'apps/web/public'), { recursive: true });
    writeFileSync(resolve(root, 'apps/web/public/x'), 'x');
    const layout = resolveWebAssetLayout(root);
    assert.match(layout.publicRoot, /apps\/web\/public$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('resolveWebAssetLayout uses app-local paths for apps/web project root', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-layout-app-'));
  try {
    mkdirSync(resolve(root, 'public'), { recursive: true });
    const layout = resolveWebAssetLayout(root);
    assert.match(layout.publicRoot, /\/public$/);
    assert.doesNotMatch(layout.publicRoot, /apps\/web\/public/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('materializeStatic resolves symlinks when cwd root is apps/web', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-materialize-app-root-'));
  try {
    const icon = resolve(root, 'public/brand/app-icons/icon.png');
    mkdirSync(dirname(icon), { recursive: true });
    writeFileSync(icon, 'icon-bytes');
    symlinkSync(
      'brand/app-icons/icon.png',
      resolve(root, 'public/favicon.png')
    );
    mkdirSync(resolve(root, '.vercel/output/static'), { recursive: true });
    symlinkSync(
      'brand/app-icons/icon.png',
      resolve(root, '.vercel/output/static/favicon.png')
    );
    assert.equal(
      resolveWebAssetLayout(root).publicRoot,
      resolve(root, 'public')
    );
    assert.equal(materializeStatic(root), 1);
    assert.equal(
      readFileSync(resolve(root, '.vercel/output/static/favicon.png'), 'utf8'),
      'icon-bytes'
    );
    assert.equal(
      lstatSync(resolve(root, '.vercel/output/static/favicon.png')).isFile(),
      true
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
