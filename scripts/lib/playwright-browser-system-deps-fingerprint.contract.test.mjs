import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(
  repoRoot,
  'scripts/lib/playwright-browser-system-deps-fingerprint.mjs'
);

function runFingerprint(env = {}) {
  return execFileSync('node', [script, 'webkit'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim();
}

test('webkit fingerprint is stable for the same Playwright and ubuntu24.04 image', () => {
  const env = {
    ImageOS: 'ubuntu24',
    ImageVersion: '2404.1.0',
  };
  const a = runFingerprint(env);
  const b = runFingerprint(env);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, b);
});

test('webkit fingerprint changes across ubuntu LTS package lists', () => {
  const ubuntu24 = runFingerprint({
    PLAYWRIGHT_DEPS_PLATFORM: 'ubuntu24.04-x64',
  });
  const ubuntu22 = runFingerprint({
    PLAYWRIGHT_DEPS_PLATFORM: 'ubuntu22.04-x64',
  });
  assert.notEqual(ubuntu24, ubuntu22);
});
