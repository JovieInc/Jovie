import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function run(command, args, options) {
  const result = spawnSync(command, args, {
    ...options,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result;
}

const SAFE_GIT_CONFIG = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  `core.hooksPath=${os.devNull}`,
  '-c',
  'core.sshCommand=',
  '-c',
  'core.askPass=',
  '-c',
  'core.pager=cat',
  '-c',
  'credential.helper=',
  '-c',
  `core.excludesFile=${os.devNull}`,
  '-c',
  `core.attributesFile=${os.devNull}`,
  '-c',
  'core.ignoreCase=false',
  '-c',
  'core.sparseCheckout=false',
];

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function isRegularFile(file) {
  try {
    return lstatSync(file).isFile();
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function linkedWorktreeLayout(root) {
  const marker = path.join(root, '.git');
  if (!isRegularFile(marker))
    throw new Error('--repo must be an isolated linked Git worktree.');
  const markerText = readFileSync(marker, 'utf8').replace(/\r?\n$/u, '');
  const markerMatch = /^gitdir: ([^\r\n]+)$/u.exec(markerText);
  if (!markerMatch)
    throw new Error('--repo must be an isolated linked Git worktree.');
  const gitDirPath = path.resolve(root, markerMatch[1]);
  const gitDir = realpathSync(gitDirPath);
  if (gitDir !== gitDirPath || !lstatSync(gitDir).isDirectory())
    throw new Error('Worktree Git directory must be a canonical directory.');
  const commonDirFile = path.join(gitDir, 'commondir');
  const backLinkFile = path.join(gitDir, 'gitdir');
  if (!isRegularFile(commonDirFile) || !isRegularFile(backLinkFile))
    throw new Error('--repo must be an isolated linked Git worktree.');
  const commonDirPath = path.resolve(
    gitDir,
    readFileSync(commonDirFile, 'utf8').replace(/\r?\n$/u, '')
  );
  const commonDir = realpathSync(commonDirPath);
  if (
    commonDir !== commonDirPath ||
    commonDir === gitDir ||
    !isInside(commonDir, gitDir) ||
    !lstatSync(commonDir).isDirectory()
  )
    throw new Error('Worktree common Git directory is unsupported.');
  const backLinkPath = path.resolve(
    gitDir,
    readFileSync(backLinkFile, 'utf8').replace(/\r?\n$/u, '')
  );
  if (realpathSync(backLinkPath) !== realpathSync(marker))
    throw new Error('Worktree Git directory does not point back to --repo.');
  const commonConfig = path.join(commonDir, 'config');
  const worktreeConfig = path.join(gitDir, 'config.worktree');
  if (
    !isRegularFile(commonConfig) ||
    (existsSync(worktreeConfig) && !isRegularFile(worktreeConfig))
  )
    throw new Error('Worktree Git config files must be regular files.');
  return {
    gitDir,
    commonDir,
    commonConfig,
    worktreeConfig,
    worktreeConfigExists: existsSync(worktreeConfig),
  };
}

function gitConfigEntries(file, repo, env, runCommand = run) {
  if (!isRegularFile(file)) return [];
  const result = runCommand(
    'git',
    ['config', '--file', file, '--null', '--list'],
    { cwd: repo, env, encoding: 'utf8' }
  );
  if (result.status !== 0)
    throw new Error(
      `Git config inspection failed: ${(result.stderr || '').trim()}`
    );
  return result.stdout
    .split('\0')
    .filter(Boolean)
    .map(entry => {
      const separator = entry.indexOf('\n');
      if (separator < 0) throw new Error('Git config entry is malformed.');
      return {
        key: entry.slice(0, separator).toLowerCase(),
        value: entry.slice(separator + 1),
      };
    });
}

function configValue(entries, key) {
  const values = entries
    .filter(entry => entry.key === key)
    .map(entry => entry.value);
  if (values.length > 1)
    throw new Error(`Git config key must not be repeated: ${key}.`);
  return values[0];
}

function configBoolean(entries, key) {
  const value = configValue(entries, key);
  if (value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`Git config key must be true or false: ${key}.`);
}

function allowedCommonConfigKey(key) {
  return (
    [
      'core.repositoryformatversion',
      'core.filemode',
      'user.name',
      'user.email',
      'core.bare',
      'core.logallrefupdates',
      'core.hookspath',
      'core.fsmonitor',
      'core.sshcommand',
      'core.askpass',
      'core.pager',
      'core.excludesfile',
      'core.attributesfile',
      'core.ignorecase',
      'core.sparsecheckout',
      'extensions.worktreeconfig',
      'lfs.repositoryformatversion',
    ].includes(key) ||
    /^branch\..+\.(?:remote|merge)$/u.test(key) ||
    /^remote\..+\.(?:url|fetch|tagopt|promisor|partialclonefilter)$/u.test(key)
  );
}

function allowedWorktreeConfigKey(key) {
  return (
    [
      'core.worktree',
      'user.name',
      'user.email',
      'core.bare',
      'core.filemode',
      'core.logallrefupdates',
      'core.hookspath',
      'core.fsmonitor',
      'core.sshcommand',
      'core.askpass',
      'core.pager',
      'core.excludesfile',
      'core.attributesfile',
      'core.ignorecase',
      'core.sparsecheckout',
    ].includes(key) ||
    /^branch\..+\.(?:remote|merge)$/u.test(key) ||
    /^remote\..+\.(?:url|fetch|tagopt|promisor|partialclonefilter)$/u.test(key)
  );
}

function isExternalGitIntegration(key) {
  return (
    key.startsWith('filter.') ||
    key.startsWith('credential.') ||
    key === 'core.askpass' ||
    key === 'diff.external' ||
    key.endsWith('.textconv')
  );
}

function requireSupportedGitConfig(layout, root, env, runCommand = run) {
  const common = gitConfigEntries(layout.commonConfig, root, env, runCommand);
  const worktreeConfigEnabled = configBoolean(
    common,
    'extensions.worktreeconfig'
  );
  if (layout.worktreeConfigExists && worktreeConfigEnabled !== true)
    throw new Error(
      'Worktree config exists without extensions.worktreeConfig enabled.'
    );
  const worktree =
    worktreeConfigEnabled === true && layout.worktreeConfigExists
      ? gitConfigEntries(layout.worktreeConfig, root, env, runCommand)
      : [];
  const entries = [...common, ...worktree];
  const includes = entries
    .filter(
      entry =>
        entry.key.startsWith('include.') || entry.key.startsWith('includeif.')
    )
    .map(entry => entry.key);
  if (includes.length)
    throw new Error(
      `Unsupported Git config includes: ${[...new Set(includes)].join(', ')}.`
    );
  const unsupported = [
    ...common
      .filter(entry => !allowedCommonConfigKey(entry.key))
      .map(entry => entry.key),
    ...worktree
      .filter(entry => !allowedWorktreeConfigKey(entry.key))
      .map(entry => entry.key),
  ];
  const external = unsupported.filter(isExternalGitIntegration);
  if (external.length)
    throw new Error(
      `Unsupported external Git integration in local config: ${[...new Set(external)].join(', ')}.`
    );
  if (unsupported.length)
    throw new Error(
      `Unsupported local Git config: ${[...new Set(unsupported)].join(', ')}.`
    );
  const repositoryFormat = configValue(common, 'core.repositoryformatversion');
  if (repositoryFormat !== '0')
    throw new Error('Only SHA-1 Git repository format is supported.');
  configBoolean(common, 'core.filemode');
  configBoolean(common, 'core.logallrefupdates');
  const lfsFormat = configValue(common, 'lfs.repositoryformatversion');
  if (lfsFormat !== undefined && lfsFormat !== '0')
    throw new Error('Unsupported Git LFS repository format.');
  const commonBare = configBoolean(common, 'core.bare');
  const worktreeBare = configBoolean(worktree, 'core.bare');
  if (
    worktreeBare === true ||
    (worktreeBare === undefined && commonBare === true)
  )
    throw new Error('Candidate Git repository must be non-bare.');
  const worktreePath = configValue(worktree, 'core.worktree');
  if (worktreePath !== undefined && worktreePath !== root)
    throw new Error('Worktree config core.worktree must match --repo.');
}

export function createGitProbe(root, env, runCommand = run) {
  const layout = linkedWorktreeLayout(root);
  env.GIT_DIR = layout.gitDir;
  env.GIT_WORK_TREE = root;
  requireSupportedGitConfig(layout, root, env, runCommand);
  return {
    run(args) {
      const result = runCommand('git', [...SAFE_GIT_CONFIG, ...args], {
        cwd: root,
        env,
        encoding: 'utf8',
      });
      if (result.status !== 0)
        throw new Error(
          `git ${args.join(' ')} failed: ${(result.stderr || '').trim()}`
        );
      return result.stdout.trim();
    },
    status() {
      const result = runCommand(
        'git',
        [
          ...SAFE_GIT_CONFIG,
          'status',
          '--porcelain=v1',
          '-z',
          '--untracked-files=all',
        ],
        { cwd: root, env, encoding: 'utf8' }
      );
      if (result.status !== 0)
        throw new Error(`git status failed: ${(result.stderr || '').trim()}`);
      return result.stdout;
    },
  };
}

export { isInside };
