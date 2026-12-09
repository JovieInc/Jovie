import assert from 'node:assert/strict';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { materializeStatic } from './materialize-vercel-static.mjs';

test('resolves Vercel product-screenshot links through the catalog when public export is absent', t => {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-static-catalog-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name, bytes = 'png-bytes') => {
    const path = resolve(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  put('.vercel/output/config.json', '{"version":3}');
  mkdirSync(resolve(root, '.vercel/output/static'));
  put(
    'apps/web/screenshot-catalog/current/artist-spec-audience-quality-desktop.png',
    'catalog-bytes'
  );
  const output = resolve(
    root,
    '.vercel/output/static/product-screenshots/artist-spec-audience-quality-desktop.png'
  );
  mkdirSync(dirname(output), { recursive: true });
  symlinkSync(
    '../../screenshot-catalog/current/artist-spec-audience-quality-desktop.png',
    output
  );
  assert.equal(materializeStatic(root), 1);
  assert.equal(lstatSync(output).isFile(), true);
});
