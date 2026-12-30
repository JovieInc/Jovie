#!/usr/bin/env node
// api-budget: github-user-core 10/hr - one disable-auto after each on-demand intake publication so agent PRs stay held
/**
 * Agent-facing CLI: submit a pushed branch to the merge-queue writer (JOV-18432).
 * Reads JSON from MERGE_QUEUE_INTAKE_JSON or the first argument path.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGh } from '../packages/api-client/gh.ts';
import { spawnSync } from './lib/child-process.mjs';
import {
  createGithubPrMergeQueueBackend,
  parseIntakeRequest,
  submitToMergeQueue,
} from './lib/merge-queue-intake.mjs';

function loadJson() {
  const fromEnv = process.env.MERGE_QUEUE_INTAKE_JSON;
  const raw = fromEnv
    ? JSON.parse(fromEnv)
    : (() => {
        const path = process.argv[2];
        if (!path) {
          console.error(
            'Usage: MERGE_QUEUE_INTAKE_JSON=\'{"branch":"cursor/foo",...}\' node scripts/merge-queue-intake.mjs'
          );
          console.error(
            '   or: node scripts/merge-queue-intake.mjs intake.json'
          );
          process.exit(2);
        }
        return JSON.parse(readFileSync(path, 'utf8'));
      })();
  const bodyFile = raw.bodyFile;
  if (bodyFile && !raw.body) {
    raw.body = readFileSync(String(bodyFile), 'utf8');
  }
  return raw;
}

/**
 * @param {import('./lib/merge-queue-intake.mjs').MergeQueueIntakeRequest} request
 * @returns {Promise<{ prUrl?: string, prNumber?: number }>}
 */
async function publishViaPrOpen(request) {
  const repoRoot = process.cwd();
  const current = spawnSync('git', ['branch', '--show-current'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).stdout?.trim();
  if (current !== request.branch) {
    throw new Error(
      `merge-queue-intake: checkout ${request.branch} first (currently on ${current || 'detached'})`
    );
  }
  const title =
    request.title ??
    `${request.metadata.linearIssueId}: ${request.branch.split('/').pop()}`;
  const refs = `Refs ${request.metadata.linearIssueId}`;
  const body =
    request.body ??
    [
      '## Summary',
      '',
      `Queue intake from branch \`${request.branch}\`.`,
      '',
      `<!-- merge-queue-intake/v1 ${JSON.stringify({
        builderModel: request.metadata.builderModel ?? null,
        risk: request.metadata.risk ?? 'medium',
      })} -->`,
      '',
      refs,
      '',
      '<!-- customer-changelog/v1 {"releaseWorthy":false} -->',
    ].join('\n');

  const bodyDir = mkdtempSync(join(tmpdir(), 'jovie-merge-queue-intake-'));
  const bodyPath = join(bodyDir, 'body.md');
  writeFileSync(bodyPath, body);
  const args = [
    'scripts/pr-open.mjs',
    'open',
    '--title',
    title,
    '--body-file',
    bodyPath,
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new Error(
      result.stderr?.trim() ||
        result.stdout?.trim() ||
        'merge-queue-intake: pr-open publication failed'
    );
  }
  const urlMatch = result.stdout.match(
    /https:\/\/github\.com\/[^\s]+\/pull\/\d+/
  );
  const numMatch = result.stdout.match(/pull\/(\d+)/);
  const prNumber = numMatch ? Number(numMatch[1]) : undefined;
  // pr-open arms squash auto-merge. Agent PRs stay held until a cross-family
  // exact-head APPROVE; intake must not leave that auto-merge armed.
  if (prNumber) {
    await runGh(['pr', 'merge', String(prNumber), '--disable-auto'], {
      priority: 'merge',
    });
  }
  return {
    prUrl: urlMatch?.[0],
    prNumber,
  };
}

const backend = createGithubPrMergeQueueBackend(publishViaPrOpen);
const receipt = await submitToMergeQueue(
  parseIntakeRequest(loadJson()),
  backend
);
console.log(JSON.stringify(receipt, null, 2));
