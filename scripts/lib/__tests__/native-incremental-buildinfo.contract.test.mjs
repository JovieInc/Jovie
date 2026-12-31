import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clearNativeIncrementalCache,
  lockfileFingerprint,
  nativeIncrementalCacheKey,
  nativeIncrementalEnabled,
  prepareNativeIncremental,
  tsconfigFingerprint,
} from '../native-incremental-buildinfo.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');

describe('native incremental buildinfo', () => {
  it('stays disabled in CI and when forced cold', () => {
    expect(nativeIncrementalEnabled({})).toBe(true);
    expect(nativeIncrementalEnabled({ CI: 'true' })).toBe(false);
    expect(nativeIncrementalEnabled({ JOVIE_TYPECHECK_NATIVE_COLD: '1' })).toBe(
      false
    );
    expect(
      nativeIncrementalEnabled({ JOVIE_TYPECHECK_NATIVE_INCREMENTAL: '0' })
    ).toBe(false);
  });

  it('changes cache key when lockfile or tsconfig changes', () => {
    const compilerVersion = '7.1.0';
    const gitHeadId = 'abc';
    const base = {
      repoRoot: ROOT,
      cwd: join(ROOT, 'apps/web'),
      projectPath: join(ROOT, 'apps/web/tsconfig.typecheck.json'),
      compilerVersion,
      lockfileId: lockfileFingerprint(ROOT),
      tsconfigId: tsconfigFingerprint(
        join(ROOT, 'apps/web/tsconfig.typecheck.json')
      ),
      gitHeadId,
    };
    const a = nativeIncrementalCacheKey(base);
    const b = nativeIncrementalCacheKey({
      ...base,
      lockfileId: 'different-lock',
    });
    expect(a).not.toBe(b);
  });

  it('drops mismatched buildinfo and writes meta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'native-inc-'));
    try {
      const project = join(dir, 'tsconfig.json');
      writeFileSync(project, '{"compilerOptions":{"strict":true}}');
      const plan = prepareNativeIncremental({
        cwd: dir,
        projectPath: project,
        repoRoot: ROOT,
        env: {},
      });
      expect(plan?.buildInfoFile).toContain('tsbuildinfo-native-');
      const meta = JSON.parse(
        readFileSync(
          join(dir, '.cache', `tsbuildinfo-native-${plan.cacheKey}.json`),
          'utf8'
        )
      );
      expect(meta.compilerVersion).toBeTruthy();
      writeFileSync(plan.buildInfoFile, '{not-json');
      const again = prepareNativeIncremental({
        cwd: dir,
        projectPath: project,
        repoRoot: ROOT,
        env: {},
      });
      expect(again.cacheKey).toBe(plan.cacheKey);
      expect(existsSync(plan.buildInfoFile)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clears native cache files only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'native-clear-'));
    try {
      mkdirSync(join(dir, '.cache'), { recursive: true });
      writeFileSync(join(dir, '.cache', 'tsbuildinfo'), 'ts6');
      writeFileSync(
        join(dir, '.cache', 'tsbuildinfo-native-deadbeef.tsbuildinfo'),
        '{}'
      );
      writeFileSync(
        join(dir, '.cache', 'tsbuildinfo-native-deadbeef.json'),
        '{}'
      );
      clearNativeIncrementalCache(dir);
      expect(readFileSync(join(dir, '.cache', 'tsbuildinfo'), 'utf8')).toBe(
        'ts6'
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
