#!/usr/bin/env node
/**
 * Marketing PR lane (Tim 2026-12-19).
 *
 *   node scripts/marketing-pr-lane.mjs classify   label one PR from its event
 *
 * classify: reads the pull_request_target payload (never PR code), lists the
 * PR's changed files and writes or removes `marketing-fast-track` with
 * GH_TOKEN. It prints `jump=true` to GITHUB_OUTPUT when it added the label to
 * a ready (non-draft) PR, so the workflow wakes Green Enroll for that PR:
 * labels written with GITHUB_TOKEN emit no labeled event.
 *
 * api-budget: github-actions-token 30/hr - classify spends at most 5 REST calls per PR event (up to 3 file pages, one label write, one label delete)
 * All calls go through packages/api-client (shared ledger, retries, breaker).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { createGitHubClient } from '../packages/api-client/github.ts';
import {
  classifyMarketingFiles,
  MAX_MARKETING_FILES,
  planMarketingLabelChange,
} from './lib/marketing-fast-track.mjs';

const FILE_PAGE_SIZE = 100;
const FILE_PAGE_LIMIT = Math.ceil(MAX_MARKETING_FILES / FILE_PAGE_SIZE);
const CALL = { timeoutMs: 10_000, maxAttempts: 2, maxWaitMs: 5_000 };

/**
 * @typedef {{
 *   rest: (method: string, path: string, body?: unknown, options?: object) =>
 *     Promise<{ status: number; text?: string; json: () => any }>;
 * }} GitHub
 */

/** @param {GitHub} github */
async function call(github, method, path, body) {
  const response = await github.rest(method, path, body, {
    ...CALL,
    priority: 'merge',
  });
  if (response.status >= 400) {
    throw new Error(`${method} ${path} -> HTTP ${response.status}`);
  }
  return response;
}

function output(env, key, value) {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

function summary(env, text) {
  if (env.GITHUB_STEP_SUMMARY)
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

/**
 * Every changed file, or null when the PR changes more than the lane admits
 * (the classifier then treats it as not marketing-only).
 * @param {GitHub} github
 */
export async function readChangedFiles(github, repo, number, changedFiles) {
  if (Number.isFinite(changedFiles) && changedFiles > MAX_MARKETING_FILES) {
    return null;
  }
  const files = [];
  for (let page = 1; page <= FILE_PAGE_LIMIT; page += 1) {
    const response = await call(
      github,
      'GET',
      `/repos/${repo}/pulls/${number}/files?per_page=${FILE_PAGE_SIZE}&page=${page}`
    );
    const rows = response.json() ?? [];
    files.push(...rows);
    if (rows.length < FILE_PAGE_SIZE) return files;
  }
  return null;
}

/**
 * @param {{ env?: NodeJS.ProcessEnv; github?: GitHub; log?: Pick<Console, 'log' | 'warn' | 'error'> }} [options]
 */
export async function classify({
  env = process.env,
  github = createGitHubClient({
    token: env.GH_TOKEN || env.GITHUB_TOKEN || '',
  }),
  log = console,
} = {}) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const pr = event.pull_request;
  const repo = env.GITHUB_REPOSITORY;
  if (!pr || !repo)
    throw new Error('pull_request event and GITHUB_REPOSITORY required');
  if (pr.state !== 'open' || pr.head?.repo?.full_name !== repo) {
    log.log(`#${pr.number}: skipped (closed or cross-repository)`);
    return { skipped: true };
  }
  const files = await readChangedFiles(
    github,
    repo,
    pr.number,
    pr.changed_files
  );
  const classification = files
    ? classifyMarketingFiles(files)
    : { marketingOnly: false, reason: 'too-many-files', outside: [] };
  const { add, remove } = planMarketingLabelChange(pr, classification);
  if (add.length) {
    await call(github, 'POST', `/repos/${repo}/issues/${pr.number}/labels`, {
      labels: add,
    });
  }
  for (const name of remove) {
    await call(
      github,
      'DELETE',
      `/repos/${repo}/issues/${pr.number}/labels/${encodeURIComponent(name)}`
    );
  }
  const jump = add.length > 0 && !pr.draft;
  output(env, 'jump', String(jump));
  const outside = classification.outside.slice(0, 5).join(', ');
  const line = `#${pr.number}: ${classification.reason} add=[${add}] remove=[${remove}] jump=${jump}${outside ? ` outside=[${outside}]` : ''}`;
  log.log(line);
  summary(env, line);
  return { classification, add, remove, jump };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [mode] = argv;
  if (mode === 'classify') {
    await classify({ env });
    return 0;
  }
  throw new Error('usage: marketing-pr-lane.mjs classify');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      process.stderr.write(
        `marketing-pr-lane: ${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exitCode = 1;
    }
  );
}
