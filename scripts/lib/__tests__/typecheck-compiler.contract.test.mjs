import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compilerCommand,
  isComposite,
  nativeArgs,
  nativeEnvironment,
  selectedCompiler,
  stripJsonc,
} from '../../typecheck-compiler.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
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
  return parseDiagnostics(
    spawnSync(
      process.execPath,
      [DISPATCHER, '-p', 'tsconfig.json', '--pretty', 'false'],
      { cwd: FIXTURE, encoding: 'utf8', env: { ...process.env, ...env } }
    )
  );
}

function parseDiagnostics(result) {
  const lines = `${result.stdout}${result.stderr}`
    .split('\n')
    .map(line => /^(.+?\(\d+,\d+\): error TS\d+):/.exec(line.trim())?.[1])
    .filter(Boolean);
  return { status: result.status, lines };
}

describe('typecheck compiler dispatcher', () => {
  it('defaults to the native checker and accepts the TypeScript 6 override', () => {
    expect(selectedCompiler({})).toBe('native');
    expect(selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'native' })).toBe(
      'native'
    );
    expect(selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'typescript' })).toBe(
      'typescript'
    );
    expect(() =>
      selectedCompiler({ JOVIE_TYPECHECK_COMPILER: 'tsgo' })
    ).toThrow();
  });

  it('forces a cold native check and drops incremental state flags', () => {
    expect(
      nativeArgs([
        '-p',
        'tsconfig.typecheck.json',
        '--noEmit',
        '--incremental',
        '--tsBuildInfoFile',
        '.cache/tsbuildinfo',
      ])
    ).toEqual([
      '-p',
      'tsconfig.typecheck.json',
      '--noEmit',
      '--incremental',
      'false',
    ]);
    expect(nativeArgs(['--noEmit'], { composite: true })).toEqual(['--noEmit']);
  });

  it('never passes CI tokens to the native binary', () => {
    const env = nativeEnvironment({
      PATH: '/usr/bin',
      HOME: '/home/runner',
      TURBO_TOKEN: 'secret',
      GITHUB_TOKEN: 'secret',
      NODE_OPTIONS: '--max-old-space-size=8192',
    });
    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/runner' });
  });

  it('reads composite through comments and path globs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'typecheck-compiler-'));
    writeFileSync(
      join(dir, 'tsconfig.json'),
      '{\n  // comment\n  "compilerOptions": {\n    "paths": { "@x/*": ["./*"] },\n    "composite": true,\n  },\n}\n'
    );
    expect(isComposite(join(dir, 'tsconfig.json'))).toBe(true);
    expect(stripJsonc('{"a": "./*", /* b */ "c": 1}')).toBe(
      '{"a": "./*",  "c": 1}'
    );
  });

  it('fails closed when the configured native binary is missing', async () => {
    await expect(
      compilerCommand(['--noEmit'], {
        env: { JOVIE_NATIVE_TSC: '/nonexistent/tsrs' },
      })
    ).rejects.toThrow(/not an executable file/);
    await expect(
      compilerCommand(['--noEmit'], {
        env: { JOVIE_NATIVE_TSC: 'relative/tsrs' },
      })
    ).rejects.toThrow(/absolute path/);
  });

  it('native checker reports every deliberate error (no silent green)', () => {
    const native = diagnostics({ JOVIE_TYPECHECK_COMPILER: 'native' });
    expect(native.status).toBe(2);
    expect(native.lines).toEqual(EXPECTED);
  });

  it('TypeScript 6 reports the same deliberate errors', () => {
    const typescript = diagnostics({ JOVIE_TYPECHECK_COMPILER: 'typescript' });
    expect(typescript.status).toBe(2);
    expect(typescript.lines).toEqual(EXPECTED);
  });

  // Runs the real web `typecheck` script on the fixture with the flags pnpm
  // appends for `pnpm --filter @jovie/web run typecheck -- --pretty false`,
  // the form the agent hooks, rules and `typecheck:web:fast` use.
  it.each(['native', 'typescript'])(
    'the web typecheck script accepts flags forwarded after `--` (%s)',
    compiler => {
      const { scripts } = JSON.parse(
        readFileSync(resolve(ROOT, 'apps/web/package.json'), 'utf8')
      );
      const dir = mkdtempSync(join(tmpdir(), 'typecheck-forwarded-'));
      try {
        copyFileSync(
          join(FIXTURE, 'deliberate-errors.ts'),
          join(dir, 'deliberate-errors.ts')
        );
        copyFileSync(
          join(FIXTURE, 'tsconfig.json'),
          join(dir, 'tsconfig.typecheck.json')
        );
        const script = scripts.typecheck.replaceAll(
          '../../scripts/',
          `${ROOT}/scripts/`
        );
        const forwarded = parseDiagnostics(
          spawnSync('sh', ['-c', `${script} -- --pretty false`], {
            cwd: dir,
            encoding: 'utf8',
            env: {
              ...process.env,
              JOVIE_TYPECHECK_COMPILER: compiler,
              TYPECHECK_SINGLEFLIGHT_DIR: join(dir, 'singleflight'),
            },
          })
        );
        expect(forwarded).toEqual({ status: 2, lines: EXPECTED });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  );
});
