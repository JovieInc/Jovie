import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { relative, resolve } from 'node:path';

export const META_SCHEMA = 'jovie-native-incremental/v1';

const sha256 = bytes =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 16);

/** @param {NodeJS.ProcessEnv} env */
export function nativeIncrementalEnabled(env) {
  if (env.JOVIE_TYPECHECK_NATIVE_COLD === '1') return false;
  if (env.JOVIE_TYPECHECK_NATIVE_INCREMENTAL === '0') return false;
  if (env.CI === 'true') return false;
  return true;
}

export function readPinnedNativeCompilerVersion(repoRoot) {
  const packageJson = JSON.parse(
    readFileSync(resolve(repoRoot, 'package.json'), 'utf8')
  );
  const version = packageJson?.devDependencies?.tsrs;
  if (typeof version !== 'string' || !version) {
    throw new Error(
      'Cannot resolve pinned tsrs version from root package.json devDependencies'
    );
  }
  return version;
}

export function lockfileFingerprint(repoRoot) {
  const path = resolve(repoRoot, 'pnpm-lock.yaml');
  if (!existsSync(path)) return 'no-lockfile';
  return sha256(readFileSync(path));
}

export function gitHeadFingerprint(repoRoot) {
  const result = spawnSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  });
  if (result.status !== 0 || !result.stdout?.trim()) return 'no-git';
  return sha256(result.stdout.trim());
}

export function tsconfigFingerprint(projectPath) {
  if (!existsSync(projectPath)) return 'missing-tsconfig';
  return sha256(readFileSync(projectPath));
}

/**
 * Stable cache id for a native incremental program (never shares TS6 paths).
 *
 * @param {{ repoRoot: string; cwd: string; projectPath: string; compilerVersion: string; lockfileId: string; tsconfigId: string; gitHeadId: string }} ids
 */
export function nativeIncrementalCacheKey(ids) {
  const projectRel = relative(ids.repoRoot, ids.projectPath).replace(
    /\\/g,
    '/'
  );
  const material = [
    META_SCHEMA,
    ids.compilerVersion,
    ids.lockfileId,
    ids.tsconfigId,
    ids.gitHeadId,
    projectRel,
  ].join('\0');
  return sha256(material);
}

function cachePaths(cwd, cacheKey) {
  const cacheDir = resolve(cwd, '.cache');
  const stem = `tsbuildinfo-native-${cacheKey}`;
  return {
    cacheDir,
    buildInfoFile: resolve(cacheDir, `${stem}.tsbuildinfo`),
    metaFile: resolve(cacheDir, `${stem}.json`),
  };
}

function readMeta(metaFile) {
  try {
    const raw = JSON.parse(readFileSync(metaFile, 'utf8'));
    if (raw?.schema !== META_SCHEMA) return null;
    return raw;
  } catch {
    return null;
  }
}

function buildInfoLooksValid(buildInfoFile) {
  if (!existsSync(buildInfoFile)) return false;
  try {
    const raw = JSON.parse(readFileSync(buildInfoFile, 'utf8'));
    return (
      raw &&
      typeof raw === 'object' &&
      Array.isArray(raw.fileNames) &&
      Array.isArray(raw.fileInfos)
    );
  } catch {
    return false;
  }
}

/**
 * Align native incremental cache with compiler/tsconfig/lockfile; drop stale state.
 *
 * @param {{ cwd: string; projectPath: string; repoRoot: string; env?: NodeJS.ProcessEnv }} options
 * @returns {{ buildInfoFile: string; cacheKey: string } | null}
 */
export function prepareNativeIncremental({
  cwd,
  projectPath,
  repoRoot,
  env = process.env,
}) {
  if (!nativeIncrementalEnabled(env)) return null;

  const compilerVersion = readPinnedNativeCompilerVersion(repoRoot);
  const lockfileId = lockfileFingerprint(repoRoot);
  const tsconfigId = tsconfigFingerprint(projectPath);
  const gitHeadId = gitHeadFingerprint(repoRoot);
  const cacheKey = nativeIncrementalCacheKey({
    repoRoot,
    cwd,
    projectPath,
    compilerVersion,
    lockfileId,
    tsconfigId,
    gitHeadId,
  });
  const paths = cachePaths(cwd, cacheKey);
  mkdirSync(paths.cacheDir, { recursive: true });

  const expectedMeta = {
    schema: META_SCHEMA,
    compilerVersion,
    lockfileId,
    tsconfigId,
    gitHeadId,
    projectPath: relative(repoRoot, projectPath).replace(/\\/g, '/'),
    cacheKey,
  };

  const stored = readMeta(paths.metaFile);
  const metaMatches =
    stored &&
    stored.compilerVersion === expectedMeta.compilerVersion &&
    stored.lockfileId === expectedMeta.lockfileId &&
    stored.tsconfigId === expectedMeta.tsconfigId &&
    stored.gitHeadId === expectedMeta.gitHeadId &&
    stored.cacheKey === expectedMeta.cacheKey;

  if (!metaMatches || !buildInfoLooksValid(paths.buildInfoFile)) {
    rmSync(paths.buildInfoFile, { force: true });
    rmSync(paths.metaFile, { force: true });
  }

  writeFileSync(paths.metaFile, `${JSON.stringify(expectedMeta, null, 2)}\n`);

  return { buildInfoFile: paths.buildInfoFile, cacheKey };
}

/** Remove every native incremental artifact under a package cache (qualification / cold resets). */
export function clearNativeIncrementalCache(cwd) {
  const cacheDir = resolve(cwd, '.cache');
  if (!existsSync(cacheDir)) return;
  for (const name of readdirSync(cacheDir)) {
    if (
      name.startsWith('tsbuildinfo-native-') &&
      (name.endsWith('.tsbuildinfo') || name.endsWith('.json'))
    ) {
      rmSync(resolve(cacheDir, name), { force: true });
    }
  }
}

export function invalidateNativeIncrementalAt(cwd, cacheKey) {
  const paths = cachePaths(cwd, cacheKey);
  rmSync(paths.buildInfoFile, { force: true });
  rmSync(paths.metaFile, { force: true });
}
