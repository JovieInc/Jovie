#!/usr/bin/env node
// api-budget: github-actions-token 2/hr - one merge-group head may resolve one PR body
// Merge-group path: load PR body for the queued head and enforce A/B receipts.

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGh } from '../../packages/api-client/gh.ts';
import { gateDecision } from './ab-pr-gate.mjs';
import { loadCiReceipts } from './ab-receipt.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';

function readGitAt(ref, path) {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      encoding: 'utf8',
    });
  } catch {
    return '';
  }
}

function readPair(base, head, path) {
  return { base: readGitAt(base, path), head: readGitAt(head, path) };
}

async function fetchPrBodyForHead(head, repo = process.env.GITHUB_REPOSITORY) {
  if (!repo || !/^[0-9a-f]{40}$/.test(head)) return '';
  const pulls = await runGh(
    [
      'api',
      `repos/${repo}/commits/${head}/pulls`,
      '--jq',
      '.[0].number // empty',
    ],
    { priority: 'default' }
  );
  if (pulls.code !== 0 || !pulls.stdout.trim()) return '';
  const number = pulls.stdout.trim();
  const pr = await runGh(
    ['api', `repos/${repo}/pulls/${number}`, '--jq', '.body // ""'],
    { priority: 'default' }
  );
  return pr.code === 0 ? pr.stdout : '';
}

async function main(argv) {
  const at = flag => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const base = at('--base') ?? process.env.GROUP_BASE;
  const head = at('--head') ?? process.env.GROUP_HEAD;
  const ciDir = at('--ci-receipts-dir') ?? process.env.AB_CI_RECEIPTS_DIR ?? '';
  if (!base || !head) {
    throw new Error('ab-pr-gate-merge-group needs --base and --head');
  }
  const body =
    at('--body') ?? process.env.PR_BODY ?? (await fetchPrBodyForHead(head));
  const changed = gitChangedFiles(base, head);
  const scoped = listScopedChanges(changed);
  const textByFile = Object.fromEntries(
    scoped.map(path => [path, readPair(base, head, path)])
  );
  const ciReceiptsByScope = ciDir ? loadCiReceipts(ciDir) : new Map();
  const decision = gateDecision({
    changed,
    head,
    base,
    body,
    textByFile,
    ciReceiptsByScope,
    ciRunId: process.env.GITHUB_RUN_ID,
  });
  if (decision.action === 'skip' || decision.action === 'pass') {
    console.log(`skill/rule A/B (merge group): ${decision.action}`);
    return;
  }
  const message = `merge group A/B gate failed: ${JSON.stringify(decision)}`;
  throw new Error(message);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2)).catch(error => {
    console.log(`::error title=skill-rule-ab::${error.message}`);
    process.exitCode = 1;
  });
}
