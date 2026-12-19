import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  compilerCommand,
  isComposite,
  nativeArgs,
  nativeEnvironment,
  selectedCompiler,
  stripJsonc,
} from './typecheck-compiler.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const DISPATCHER = resolve(ROOT, 'scripts/typecheck-compiler.mjs');
const FIXTURE = resolve(ROOT, 'scripts/__fixtures__/typecheck-compiler');

// The exact diagnostics of the deliberate-error fixture. TypeScript 6,
// Microsoft's TypeScript 7.1.2 and tsrs 7.1.0 all report this list (JOV-8258).
const EXPECTED = [
  'deliberate-errors.ts(9,14): error TS2322',
  'deliberate-errors.ts(11,14): error TS2741',
  'deliberate-errors.ts(14,17): error TS2339',
  'deliberate-errors.ts(18,19): error TS2345',
  'deliberate-errors.ts(21,29): error TS7006',
];

function diagnostics(env) {
  const result = spawnSync(
    process.execPath,
    [DISPATCHER, '-p', 'tsconfig.json', '--pretty', 'false'],
    { cwd: FIXTURE, encoding: 'utf8', env: { ...process.env, ...env } }
  );
  const lines = `${result.stdout}${result.stderr}`
    .split('\n')
    .map(line => /^(.+?\(\d+,\d+\): error TS\d+):/.exec(line.trim())?.[1])
    .filter(Boolean);
  return { status: result.status, lines };
}

describe('typecheck compiler dispatcher', () => {
  it('defaults to the native checker and accepts the TypeScript 6 override', () => {
    assert.equal(selectedCompiler({}), 'native');
    assert.equal(
      selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'native' }),
      'native'
    );
    assert.equal(
      selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'typescript' }),
      'typescript'
    );
    assert.throws(() => selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'tsgo' }));
  });

  it('forces a cold native check and drops incremental state flags', () => {
    assert.deepEqual(
      nativeArgs([
        '-p',
        'tsconfig.typecheck.json',
        '--noEmit',
        '--incremental',
        '--tsBuildInfoFile',
        '.cache/tsbuildinfo',
      ]),
      ['-p', 'tsconfig.typecheck.json', '--noEmit', '--incremental', 'false']
    );
    assert.deepEqual(nativeArgs(['--noEmit'], { composite: true }), [
      '--noEmit',
    ]);
  });

  it('never passes CI tokens to the native binary', () => {
    const env = nativeEnvironment({
      PATH: '/usr/bin',
      HOME: '/home/runner',
      TURBO_TOKEN: 'secret',
      GITHUB_TOKEN: 'secret',
      NODE_OPTIONS: '--max-old-space-size=8192',
    });
    assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/home/runner' });
  });

  it('reads composite through comments and path globs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'typecheck-compiler-'));
    writeFileSync(
      join(dir, 'tsconfig.json'),
      '{\n  // comment\n  "compilerOptions": {\n    "paths": { "@x/*": ["./*"] },\n    "composite": true,\n  },\n}\n'
    );
    assert.equal(isComposite(join(dir, 'tsconfig.json')), true);
    assert.equal(
      stripJsonc('{"a": "./*", /* b */ "c": 1}'),
      '{"a": "./*",  "c": 1}'
    );
  });

  it('fails closed when the configured native binary is missing', async () => {
    await assert.rejects(
      compilerCommand(['--noEmit'], {
        env: { JOVIE_NATIVE_TSC: '/nonexistent/tsrs' },
      }),
      /not an executable file/
    );
    await assert.rejects(
      compilerCommand(['--noEmit'], {
        env: { JOVIE_NATIVE_TSC: 'relative/tsrs' },
      }),
      /absolute path/
    );
  });

  it('native checker reports every deliberate error (no silent green)', () => {
    const native = diagnostics({ JOVIE_TYPECHECK_COMPILER: 'native' });
    assert.equal(native.status, 2);
    assert.deepEqual(native.lines, EXPECTED);
  });

  it('TypeScript 6 reports the same deliberate errors', () => {
    const typescript = diagnostics({ JOVIE_TYPECHECK_COMPILER: 'typescript' });
    assert.equal(typescript.status, 2);
    assert.deepEqual(typescript.lines, EXPECTED);
  });
});
