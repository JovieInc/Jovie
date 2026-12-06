import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  countSource,
  isScanned,
  scan,
  shrink,
} from './doppler-ratchet.mjs';

test('counts Doppler CLI calls, not mentions', () => {
  const text = [
    'doppler run --project jovie-web --config dev -- pnpm dev',
    'doppler secrets get X --plain',
    'doppler setup --project jovie-web',
    '# install the doppler CLI',
    'DOPPLER_TOKEN: ${{ secrets.DOPPLER_TOKEN_PRD }}',
    'doppler run-something',
  ].join('\n');
  assert.equal(countSource(text), 3);
});

test('scans code and config, skips docs and tests', () => {
  assert.equal(isScanned('.github/workflows/production-release.yml'), true);
  assert.equal(isScanned('scripts/setup.sh'), true);
  assert.equal(isScanned('package.json'), true);
  assert.equal(isScanned('docs/DOPPLER_SETUP.md'), false);
  assert.equal(isScanned('scripts/dev-web-fast.test.mjs'), false);
  assert.equal(isScanned('apps/web/tests/e2e/a.ts'), false);
  assert.equal(isScanned('scripts/invariants/doppler-ratchet.mjs'), false);
});

test('a new file or a grown count fails; a drop is shrinkable', () => {
  const baseline = { total: 3, files: { 'a.sh': 2, 'b.yml': 1 } };
  const files = { 'a.sh': 'doppler run -- x', 'c.sh': 'doppler run -- y' };
  const found = scan(Object.keys(files), f => files[f]);
  const { violations, shrinkable } = compare(found, baseline);
  assert.equal(violations.length, 1);
  assert.match(violations[0], /c\.sh has 1/);
  assert.deepEqual(
    shrinkable.map(s => s.file),
    ['a.sh', 'b.yml']
  );
});

test('shrink never raises a ceiling', () => {
  const baseline = { total: 3, files: { 'a.sh': 2, 'b.yml': 1 } };
  const next = shrink({ 'a.sh': 1, 'b.yml': 5, 'c.sh': 4 }, baseline);
  assert.deepEqual(next.files, { 'a.sh': 1, 'b.yml': 1 });
  assert.equal(next.total, 2);
});
