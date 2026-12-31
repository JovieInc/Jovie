import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(
  repoRoot,
  'scripts/lib/playwright-browser-system-deps-installed.mjs'
);

test('reports missing webkit packages when dpkg does not have them', () => {
  let status = 0;
  let stderr = '';
  try {
    execFileSync('node', [script, 'webkit'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    status = error.status ?? 1;
    stderr = error.stderr?.toString() ?? '';
  }
  assert.equal(status, 1);
  assert.match(stderr, /Missing \d+\/\d+ Playwright webkit system packages/);
});
