#!/usr/bin/env node
/**
 * JOV-INV-020 ingress: open PRs with a non-main base must be draft stacks with
 * a native contract and depth ≤ STACK_MAX_DEPTH.
 * api-budget: github-actions-token 500/hr - 100 PR events with at most five ancestry reads each.
 */
import { pathToFileURL } from 'node:url';
import {
  fetchPullRequest,
  defaultGithub as gh,
  hasNativeStackContract,
  STACK_HEADING,
  STACK_MAX_DEPTH,
  stackDepth,
  validStackRoot,
  walkStackChain,
} from '../lib/pr-stack.mjs';

/** @param {{ number: number, baseRefName: string, isDraft: boolean, body: string, isCrossRepository?: boolean }} pr */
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
  const root = chain[0];
  if (root?.baseRefName !== 'main' || pr.isCrossRepository) {
    errors.push('draft-stack: expected an open same-repository path to main');
  } else if (!validStackRoot(root)) {
    errors.push(
      'draft-stack: root needs a named integrator and valid deadline'
    );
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
