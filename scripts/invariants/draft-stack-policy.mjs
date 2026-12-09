#!/usr/bin/env node
/**
 * JOV-INV-020 ingress: open PRs with a non-main base must be draft stacks with
 * a native contract and depth ≤ STACK_MAX_DEPTH.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  fetchPullRequest,
  hasNativeStackContract,
  STACK_DEADLINE_RE,
  STACK_HEADING,
  STACK_INTEGRATOR_RE,
  STACK_MAX_DEPTH,
  stackDepth,
  walkStackChain,
} from '../lib/pr-stack.mjs';

const runGh = (cwd, args) =>
  spawnSync(
    'node',
    [
      path.join(cwd, 'packages/api-client/cli.ts'),
      'gh',
      '--priority',
      'default',
      '--',
      ...args,
    ],
    { cwd, encoding: 'utf8' }
  );

function github(cwd) {
  return (repoCwd, args) => runGh(cwd, args);
}

/** @param {{ number: number, baseRefName: string, isDraft: boolean, body: string }} pr */
export function evaluateDraftStackPolicy(pr, chain) {
  const errors = [];
  if (pr.baseRefName === 'main') return { errors, depth: chain.length };
  if (!pr.isDraft) {
    errors.push(
      'draft-stack: non-main base PRs must stay draft until restacked onto main'
    );
  }
  if (!hasNativeStackContract(pr.body)) {
    errors.push(`draft-stack: body must include ${STACK_HEADING}`);
  }
  const depth = stackDepth(chain);
  if (depth > STACK_MAX_DEPTH) {
    errors.push(
      `draft-stack: depth ${depth} exceeds JOV-INV-020 maximum ${STACK_MAX_DEPTH}`
    );
  }
  if (chain[0]?.number === pr.number && pr.baseRefName === 'main') {
    if (!STACK_INTEGRATOR_RE.test(pr.body)) {
      errors.push(
        'draft-stack: stack root requires <!-- stack-integrator: login -->'
      );
    }
    if (!STACK_DEADLINE_RE.test(pr.body)) {
      errors.push(
        'draft-stack: stack root requires <!-- stack-deadline: ISO-8601 -->'
      );
    }
  }
  return { errors, depth };
}

export function main(argv = process.argv.slice(2), log = console.error) {
  const repoRoot = process.cwd();
  const number = Number(
    argv[0] ||
      process.env.PR_NUMBER ||
      process.env.GITHUB_EVENT_PULL_REQUEST_NUMBER
  );
  if (!Number.isInteger(number) || number <= 0) {
    log('draft-stack-policy: PR number required');
    return 2;
  }
  const gh = github(repoRoot);
  const pr = fetchPullRequest(gh, repoRoot, number);
  if (pr.state !== 'OPEN') {
    process.stdout.write('draft-stack-policy: skip (PR not open)\n');
    return 0;
  }
  const chain = walkStackChain(gh, repoRoot, pr);
  const { errors } = evaluateDraftStackPolicy(pr, chain);
  if (errors.length) {
    for (const error of errors) log(`::error::${error}`);
    return 1;
  }
  process.stdout.write(
    `draft-stack-policy: ok depth=${chain.length} base=${pr.baseRefName}\n`
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main();
}
