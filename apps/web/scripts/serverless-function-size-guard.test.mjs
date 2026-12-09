import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  evaluateSizes,
  formatMiB,
  functionKeyFromNftPath,
  HARD_LIMIT_BYTES,
  measureNftTraceBytes,
  runGuard,
} from './serverless-function-size-guard.mjs';

test('functionKeyFromNftPath strips server root and .nft.json', () => {
  const serverRoot = '/repo/apps/web/.next/server';
  const nft = join(serverRoot, 'app/api/chat/route.js.nft.json');
  assert.equal(
    functionKeyFromNftPath(nft, serverRoot),
    'app/api/chat/route.js'
  );
});

test('measureNftTraceBytes sums traced files once', () => {
  const root = mkdtempSync(join(tmpdir(), 'nft-'));
  const handlerDir = join(root, 'app/api/ping');
  mkdirSync(handlerDir, { recursive: true });
  writeFileSync(join(handlerDir, 'route.js'), 'a'.repeat(100));
  writeFileSync(join(handlerDir, 'shared.js'), 'b'.repeat(50));
  const nftPath = join(handlerDir, 'route.js.nft.json');
  writeFileSync(
    nftPath,
    JSON.stringify({
      version: 1,
      files: ['./route.js', './shared.js', './route.js'],
    })
  );
  assert.equal(measureNftTraceBytes(nftPath), 150);
  rmSync(root, { recursive: true, force: true });
});

test('evaluateSizes fails new routes above hard cap', () => {
  const over = HARD_LIMIT_BYTES + 1;
  const { errors } = evaluateSizes({ 'app/api/new/route.js': over }, {});
  assert.equal(errors.length, 1);
  assert.match(errors[0], /hard cap/);
});

test('evaluateSizes allows grandfathered growth only downward', () => {
  const bytes = HARD_LIMIT_BYTES + 5_000_000;
  const baseline = { 'app/api/chat/route.js': bytes };
  assert.deepEqual(
    evaluateSizes({ 'app/api/chat/route.js': bytes - 1 }, baseline).errors,
    []
  );
  const { errors } = evaluateSizes(
    { 'app/api/chat/route.js': bytes + 1 },
    baseline
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0], /> baseline/);
});

test('runGuard check passes a fixture under cap', () => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'srv-guard-'));
  const nextDir = join(repoRoot, 'apps/web/.next');
  const serverRoot = join(nextDir, 'server');
  const handlerDir = join(serverRoot, 'app/api/ping');
  mkdirSync(handlerDir, { recursive: true });
  mkdirSync(join(repoRoot, 'apps/web/scripts'), { recursive: true });
  writeFileSync(join(handlerDir, 'route.js'), 'x');
  writeFileSync(
    join(handlerDir, 'route.js.nft.json'),
    JSON.stringify({ version: 1, files: ['./route.js'] })
  );
  writeFileSync(
    join(repoRoot, 'apps/web/scripts/serverless-function-size-baseline.json'),
    JSON.stringify({ schema: 'x', functions: {} }, null, 2)
  );
  const result = runGuard({ repoRoot, nextDir, mode: 'check' });
  assert.equal(result.code, 0);
  rmSync(repoRoot, { recursive: true, force: true });
});

test('formatMiB prints two decimals', () => {
  assert.equal(formatMiB(1048576), '1.00 MiB');
});
