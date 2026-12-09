import { execFileSync, spawnSync } from 'node:child_process';

const [, , task, ...rawExtraArgs] = process.argv;
const extraArgs =
  rawExtraArgs[0] === '--' ? rawExtraArgs.slice(1) : rawExtraArgs;

if (!task) {
  console.error(
    'Usage: node scripts/run-scoped-turbo-task.mjs <task> [...args]'
  );
  process.exit(1);
}

function tryExec(command, args) {
  try {
    return execFileSync(command, args, {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function resolveMergeBase() {
  const baseCandidates = [
    'origin/develop',
    'origin/main',
    'develop',
    'main',
  ].filter(Boolean);

  for (const base of baseCandidates) {
    const exists = tryExec('git', ['rev-parse', '--verify', base]);
    if (!exists) continue;

    const mergeBase = tryExec('git', ['merge-base', 'HEAD', base]);
    if (mergeBase) {
      return { base, mergeBase };
    }
  }

  return null;
}

function buildFallbackTurboArgs() {
  return [task, ...extraArgs];
}

function agentTypecheckConcurrencyArgs(taskName, args) {
  if (taskName !== 'typecheck') return args;
  if (process.env.CI || process.env.GITHUB_ACTIONS) return args;
  if (args.some(a => a === '--concurrency' || a.startsWith('--concurrency=')))
    return args;
  return ['--concurrency=1', ...args];
}

const mergeBase = resolveMergeBase();
const headSha = tryExec('git', ['rev-parse', 'HEAD']);
let turboArgs = mergeBase
  ? mergeBase.mergeBase === headSha
    ? buildFallbackTurboArgs()
    : [task, '--affected', ...extraArgs]
  : buildFallbackTurboArgs();
turboArgs = [task, ...agentTypecheckConcurrencyArgs(task, turboArgs.slice(1))];

if (mergeBase) {
  if (mergeBase.mergeBase === headSha) {
    console.log(
      `Skipping turbo --affected for ${task}; HEAD matches merge base against ${mergeBase.base}.`
    );
  } else {
    console.log(
      `Using turbo --affected for ${task}; merge base found against ${mergeBase.base}.`
    );
  }
}

const result = spawnSync('node', ['scripts/turbo-local.mjs', ...turboArgs], {
  cwd: process.cwd(),
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
