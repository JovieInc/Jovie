#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  applyStackContractToChild,
  defaultGithub,
  fetchPullRequest,
  gitRebaseUpdateRefs,
  REPOSITORY,
} from './lib/pr-stack.mjs';
import { main as prOpenMain } from './pr-open.mjs';

const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { encoding: 'utf8', ...opts });

function usage() {
  process.stdout.write(`usage: pr-stack <create|restack|unstack|contract> [flags]
  create --parent <pr> [--branch NAME] [--title TEXT] [--body-file PATH]
  restack --branch NAME --upstream <old-parent-tip-sha> [--onto origin/main] [--lease <old-head-sha>]
  unstack --child <pr> [--dry-run]
  contract --parent <pr> --child <pr> [--body-file PATH]
`);
}

function parse(argv) {
  const a = {
    cmd: argv[0],
    repo: process.cwd(),
    onto: 'origin/main',
    dryRun: false,
  };
  for (let i = 1; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = () => argv[++i];
    if (flag === '--parent') a.parent = Number(next());
    else if (flag === '--child') a.child = Number(next());
    else if (flag === '--branch') a.branch = next();
    else if (flag === '--title') a.title = next();
    else if (flag === '--integrator') a.integrator = next();
    else if (flag === '--deadline') a.deadlineIso = next();
    else if (flag === '--onto') a.onto = next();
    else if (flag === '--upstream') a.upstream = next();
    else if (flag === '--lease') a.lease = next();
    else if (flag === '--body-file') a.bodyFile = next();
    else if (flag === '--repo') a.repo = path.resolve(next());
    else if (flag === '--dry-run') a.dryRun = true;
  }
  return a;
}

function git(cwd, args) {
  const result = run('git', args, { cwd });
  if (result.status !== 0) throw new Error(result.stderr || 'git failed');
  return result.stdout.trim();
}

function githubFor(repoRoot) {
  return (cwd, args, options) => defaultGithub(repoRoot, args, options);
}

async function cmdCreate(a, log = console.log) {
  const gh = githubFor(a.repo);
  const parent = fetchPullRequest(gh, a.repo, a.parent);
  if (parent.state !== 'OPEN')
    throw new Error(`parent #${a.parent} must be open`);
  const branch = git(a.repo, ['branch', '--show-current']);
  if (!branch || branch === 'main' || (a.branch && a.branch !== branch))
    throw new Error(
      'check out the committed child branch before creating its PR'
    );
  git(a.repo, ['fetch', 'origin', parent.headRefName, 'main']);
  git(a.repo, ['merge-base', '--is-ancestor', parent.headRefOid, 'HEAD']);
  if (git(a.repo, ['rev-parse', 'HEAD']) === parent.headRefOid)
    throw new Error('commit the child changes before creating its PR');
  const openArgs = [
    'open',
    '--repo',
    a.repo,
    '--base',
    parent.headRefName,
    '--title',
    a.title || `stack child of #${a.parent}`,
    '--draft',
    '--stack-on',
    String(a.parent),
  ];
  if (a.bodyFile) openArgs.push('--body-file', a.bodyFile);
  return prOpenMain(openArgs, log);
}

function cmdRestack(a, log = console.log) {
  if (!a.branch || !a.upstream) {
    throw new Error(
      'restack requires --branch and --upstream <old-parent-tip-sha>'
    );
  }
  git(a.repo, ['fetch', 'origin', 'main', a.branch]);
  const head = gitRebaseUpdateRefs(
    (cmd, args, opts) => run(cmd, args, { cwd: a.repo, ...opts }),
    {
      onto: a.onto,
      upstream: a.upstream,
      branch: a.branch,
      forceWithLease: a.lease,
      cwd: a.repo,
    }
  );
  log(`restacked ${a.branch} → ${head.slice(0, 12)}`);
  return 0;
}

async function cmdUnstack(a) {
  const result = run('bash', ['scripts/unstack-merged-parent.sh'], {
    cwd: a.repo,
    env: {
      ...process.env,
      REPO: REPOSITORY,
      CHILD_PR: String(a.child),
      DRY_RUN: a.dryRun ? '1' : '0',
    },
    stdio: 'inherit',
  });
  if (result.status !== 0) return result.status ?? 1;
  if (a.dryRun) return 0;
  const preflight = run('pnpm', ['preflight:changed'], {
    cwd: a.repo,
    stdio: 'inherit',
  });
  return preflight.status ?? 1;
}

function cmdContract(a, log = console.log) {
  const gh = githubFor(a.repo);
  const childBody = a.bodyFile
    ? readFileSync(a.bodyFile, 'utf8')
    : fetchPullRequest(gh, a.repo, a.child).body;
  log(
    applyStackContractToChild({
      github: gh,
      cwd: a.repo,
      parentNumber: a.parent,
      childNumber: a.child,
      childBody,
      integrator: a.integrator,
      deadlineIso: a.deadlineIso,
    })
  );
  return 0;
}

export async function main(argv = process.argv.slice(2), log = console.log) {
  const a = parse(argv);
  if (!['create', 'restack', 'unstack', 'contract'].includes(a.cmd)) {
    usage();
    return 2;
  }
  try {
    if (a.cmd === 'create') return await cmdCreate(a, log);
    if (a.cmd === 'restack') return cmdRestack(a, log);
    if (a.cmd === 'unstack') return await cmdUnstack(a);
    return cmdContract(a, log);
  } catch (error) {
    log(`FAIL  ${error.message}`);
    return 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
