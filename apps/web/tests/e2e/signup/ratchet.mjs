import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import known from './known.json' with { type: 'json' };

const path = 'apps/web/tests/e2e/signup/known.json';
const base = process.argv[2];
assert.match(base, /^[0-9a-f]{40}$/);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
// Only the introducing PR has no base file. Missing history must throw.
const before = git('ls-tree', base, '--', path)
  ? JSON.parse(git('show', base + ':' + path))
  : null;
assert.equal(new Set(known).size, known.length);
for (const key of known) {
  assert.match(key, /^[A-E]\/[-a-z_/]+$/);
  if (before) assert.ok(before.includes(key), 'New signup failure: ' + key);
}
