import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const EVAL = join(ROOT, 'scripts/funding-loop/funding-application-eval.mjs');

test('funding application eval meets monotonic ratchet floors', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', EVAL], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /funding-application-eval: ok/);
});
