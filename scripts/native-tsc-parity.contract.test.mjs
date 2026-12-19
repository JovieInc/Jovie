import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { resolveNativeTsc } from './lib/native-tsc.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURE = 'scripts/fixtures/native-tsc-parity';

/** @param {string} file @param {string[]} prefix */
function diagnostics(file, prefix) {
  const result = spawnSync(
    file,
    [...prefix, '-p', FIXTURE, '--pretty', 'false'],
    { cwd: ROOT, encoding: 'utf8' }
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 2, `${result.stdout}${result.stderr}`);
  return result.stdout;
}

test('native tsc reports the same diagnostics as TypeScript 6 on deliberate errors', () => {
  const native = resolveNativeTsc();
  assert.equal(native.error, null);
  const reference = diagnostics(process.execPath, [
    resolve(ROOT, 'node_modules/typescript/bin/tsc'),
  ]);
  const actual = diagnostics(native.executable, []);
  assert.deepEqual([...new Set(reference.match(/TS\d+/g))].sort(), [
    'TS2307',
    'TS2322',
    'TS2339',
    'TS2345',
    'TS2353',
    'TS2366',
    'TS2375',
    'TS2532',
    'TS2678',
    'TS2741',
    'TS7006',
  ]);
  assert.equal(actual, reference);
});

test('native tsc resolution names the missing platform binary', () => {
  const resolved = resolveNativeTsc({ platform: 'plan9', arch: 'mips' });
  assert.equal(resolved.executable, null);
  assert.match(resolved.error, /@typescript\/typescript-plan9-mips/);
});
