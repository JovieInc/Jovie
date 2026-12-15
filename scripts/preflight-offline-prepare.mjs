#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
/**
 * Explicit, credential-free dependency preparation for a linked scratch
 * worktree whose dependency inputs match HEAD. This is separate from
 * scripts/setup.sh and only runs a pnpm@9.15.9 frozen offline install with
 * lifecycle scripts disabled.
 *
 * Usage:
 *   node scripts/preflight-offline-prepare.mjs \
 *     --repo /absolute/worktree --head <commit> --lock-sha256 <digest> \
 *     --store-dir /absolute/existing/pnpm/store
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE =
  'Usage: node scripts/preflight-offline-prepare.mjs --repo PATH --head SHA --lock-sha256 SHA --store-dir PATH';
const SHA256 = /^[a-f0-9]{64}$/u;
const REPO_NPMRC = 'engine-strict=false\n';

function parseArgs(argv) {
  const values = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (!['--repo', '--head', '--lock-sha256', '--store-dir'].includes(flag))
      throw new Error(`Unknown argument: ${flag}. ${USAGE}`);
    const value = argv[++i];
    if (!value || value.startsWith('--'))
      throw new Error(`Missing value for ${flag}. ${USAGE}`);
    if (values.has(flag)) throw new Error(`Duplicate argument: ${flag}`);
    values.set(flag, value);
  }
  for (const flag of ['--repo', '--head', '--lock-sha256', '--store-dir'])
    if (!values.has(flag)) throw new Error(`Missing ${flag}. ${USAGE}`);
  const repo = values.get('--repo');
  const storeDir = values.get('--store-dir');
  if (!path.isAbsolute(repo) || !path.isAbsolute(storeDir))
    throw new Error('--repo and --store-dir must be absolute paths.');
  const head = values.get('--head');
  const lockSha256 = values.get('--lock-sha256');
  if (!/^[a-f0-9]{40}$/u.test(head))
    throw new Error('--head must be a full lowercase Git commit SHA.');
  if (!SHA256.test(lockSha256))
    throw new Error('--lock-sha256 must be a lowercase SHA-256 digest.');
  return { repo, head, lockSha256, storeDir };
}

function run(command, args, options) {
  const result = spawnSync(command, args, {
    ...options,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result;
}

function git(repo, args, env) {
  const result = run('git', args, { cwd: repo, env });
  if (result.status !== 0)
    throw new Error(
      `git ${args.join(' ')} failed: ${(result.stderr || '').trim()}`
    );
  return result.stdout.trim();
}

function gitStatus(repo, env) {
  const result = run(
    'git',
    ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    { cwd: repo, env }
  );
  if (result.status !== 0)
    throw new Error(`git status failed: ${(result.stderr || '').trim()}`);
  return result.stdout;
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function dependencyInput(file) {
  const basename = path.posix.basename(file);
  return (
    [
      '.nvmrc',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      '.pnpmfile.cjs',
      '.pnpmfile.mjs',
      '.pnpmfile.js',
      'pnpmfile.cjs',
      'pnpmfile.mjs',
      'pnpmfile.js',
    ].includes(file) ||
    basename === 'package.json' ||
    basename === '.npmrc' ||
    file.startsWith('patches/')
  );
}

function requireDependencyInputsUnchanged(repo, gitEnv) {
  const status = gitStatus(repo, gitEnv);
  const entries = status
    .split('\0')
    .filter(Boolean)
    .map(entry => ({
      code: entry.slice(0, 2),
      file: entry.slice(3),
    }));
  const changed = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    changed.push(entry.file);
    if (/[RC]/u.test(entry.code)) changed.push(entries[++i]?.file ?? '');
  }
  const alteredInputs = changed.filter(dependencyInput);
  if (alteredInputs.length)
    throw new Error(
      `Dependency inputs differ from HEAD: ${alteredInputs.join(', ')}.`
    );
  return status;
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function requireSafeInputs(repo, head, lockSha256, storeDir, gitEnv) {
  const root = realpathSync(repo);
  if (root !== path.resolve(repo))
    throw new Error('--repo must be a canonical, non-symlink path.');
  const gitFile = path.join(root, '.git');
  if (!existsSync(gitFile) || !lstatSync(gitFile).isFile())
    throw new Error('--repo must be an isolated linked Git worktree.');
  if (git(root, ['rev-parse', '--show-toplevel'], gitEnv) !== root)
    throw new Error('--repo is not the worktree root.');
  if (git(root, ['rev-parse', 'HEAD'], gitEnv) !== head)
    throw new Error('HEAD does not match the requested candidate commit.');
  const status = requireDependencyInputsUnchanged(root, gitEnv);
  const packageJson = JSON.parse(
    readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  if (packageJson.packageManager !== 'pnpm@9.15.9')
    throw new Error('Candidate must pin pnpm@9.15.9 exactly.');
  const nodePin = readFileSync(path.join(root, '.nvmrc'), 'utf8').trim();
  if (process.version !== `v${nodePin}`)
    throw new Error(`Node ${nodePin} is required; found ${process.version}.`);
  const npmrc = readFileSync(path.join(root, '.npmrc'), 'utf8');
  if (npmrc !== REPO_NPMRC)
    throw new Error('Candidate .npmrc contains unsupported install inputs.');
  for (const file of [
    '.pnpmfile.cjs',
    '.pnpmfile.mjs',
    '.pnpmfile.js',
    'pnpmfile.cjs',
    'pnpmfile.mjs',
    'pnpmfile.js',
  ])
    if (existsSync(path.join(root, file)))
      throw new Error(`Unsupported executable package-manager input: ${file}`);
  for (const patchPath of Object.values(
    packageJson.pnpm?.patchedDependencies ?? {}
  )) {
    const resolvedPatch =
      typeof patchPath === 'string' ? path.resolve(root, patchPath) : '';
    if (
      typeof patchPath !== 'string' ||
      !patchPath.startsWith('patches/') ||
      !isInside(root, resolvedPatch) ||
      !existsSync(resolvedPatch) ||
      lstatSync(resolvedPatch).isSymbolicLink() ||
      realpathSync(resolvedPatch) !== resolvedPatch ||
      !lstatSync(resolvedPatch).isFile()
    )
      throw new Error(
        'Candidate has an unsupported or missing package patch input.'
      );
  }
  const lock = path.join(root, 'pnpm-lock.yaml');
  if (sha256(lock) !== lockSha256)
    throw new Error('Candidate pnpm-lock.yaml does not match --lock-sha256.');
  for (const dir of [
    path.join(root, 'node_modules'),
    path.join(root, 'apps/web/node_modules'),
  ])
    if (existsSync(dir))
      throw new Error(`Refusing pre-existing dependency directory: ${dir}`);
  const canonicalStore = realpathSync(storeDir);
  if (canonicalStore !== path.resolve(storeDir))
    throw new Error('--store-dir must be a canonical, non-symlink path.');
  if (!lstatSync(canonicalStore).isDirectory())
    throw new Error('--store-dir must be an existing directory.');
  if (!existsSync(path.join(canonicalStore, 'files')))
    throw new Error('--store-dir is not an existing pnpm content store.');
  if (isInside(root, canonicalStore) || isInside(canonicalStore, root))
    throw new Error('Candidate worktree and pnpm store must be separate.');
  return { root, lock, status };
}

export function prepareOffline(
  argv,
  { env = process.env, runCommand = run, log = console.log } = {}
) {
  const { repo, head, lockSha256, storeDir } = parseArgs(argv);
  const gitEnv = {
    PATH: env.PATH ?? '',
    HOME: env.HOME ?? os.homedir(),
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const { root, lock, status } = requireSafeInputs(
    repo,
    head,
    lockSha256,
    storeDir,
    gitEnv
  );
  const tempHome = mkdtempSync(path.join(os.tmpdir(), 'jovie-preflight-home-'));
  try {
    const emptyConfig = path.join(tempHome, 'empty.npmrc');
    writeFileSync(emptyConfig, '');
    const safeEnv = {
      PATH: env.PATH ?? '',
      HOME: tempHome,
      TMPDIR: env.TMPDIR ?? os.tmpdir(),
      CI: 'true',
      COREPACK_ENABLE_NETWORK: '0',
      COREPACK_HOME:
        env.COREPACK_HOME ??
        path.join(os.homedir(), '.cache', 'node', 'corepack'),
      npm_config_globalconfig: emptyConfig,
      npm_config_userconfig: emptyConfig,
      npm_config_ignore_scripts: 'true',
      npm_config_offline: 'true',
    };
    const version = runCommand('pnpm', ['--version'], {
      cwd: root,
      env: safeEnv,
      encoding: 'utf8',
    });
    if (version.error) throw version.error;
    if (version.status !== 0 || version.stdout.trim() !== '9.15.9')
      throw new Error(
        'Pinned pnpm@9.15.9 is unavailable; install not attempted.'
      );
    const install = runCommand(
      'pnpm',
      [
        'install',
        '--offline',
        '--frozen-lockfile',
        '--ignore-scripts',
        '--store-dir',
        realpathSync(storeDir),
      ],
      { cwd: root, env: safeEnv, stdio: 'inherit' }
    );
    if (install.error) throw install.error;
    if (install.status !== 0)
      throw new Error(
        `Offline frozen install failed (${install.status ?? install.signal}); no network fallback was attempted.`
      );
    const installedLock = path.join(root, 'node_modules/.pnpm/lock.yaml');
    if (!existsSync(installedLock) || sha256(installedLock) !== sha256(lock))
      throw new Error(
        'Installed pnpm lock copy does not match the candidate lockfile.'
      );
    for (const dir of [
      path.join(root, 'node_modules'),
      path.join(root, 'apps/web/node_modules'),
    ]) {
      if (!existsSync(dir) || lstatSync(dir).isSymbolicLink())
        throw new Error(
          `Install did not create an isolated dependency tree: ${dir}`
        );
      if (!isInside(root, realpathSync(dir)))
        throw new Error(
          `Dependency tree resolves outside the candidate worktree: ${dir}`
        );
    }
    if (git(root, ['rev-parse', 'HEAD'], gitEnv) !== head)
      throw new Error('Candidate HEAD changed during preparation.');
    if (requireDependencyInputsUnchanged(root, gitEnv) !== status)
      throw new Error('Candidate worktree changed during preparation.');
    log(
      `Prepared HEAD ${head}; dependency inputs and installed lockfile match the requested digest.`
    );
    return 0;
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
  }
}

export function main(argv, options) {
  try {
    return prepareOffline(argv, options);
  } catch (error) {
    (options?.log ?? console.error)(
      `Offline preflight preparation refused: ${error.message}`
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
