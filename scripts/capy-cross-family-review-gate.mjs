#!/usr/bin/env node
/**
 * Required-check evaluator for Capy Cross-Family Review (JOV-18433).
 * Agent PRs pass only with an exact-head capy-ai[bot] review that has no
 * findings and names a non-Grok model. GitHub APPROVE is not required.
 *
 * api-budget: github-app-core 120/hr - up to 4 REST reads per evaluation
 * (PR, head commit, reviews, issue comments) on pull_request, review,
 * comment, and merge_group.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';
import { evaluateCrossFamilyLaneAdmission } from './lib/cross-family-lane-admission.mjs';

const QUEUE_FRONT_RE =
  /^gh-readonly-queue\/main\/pr-([1-9][0-9]*)-([0-9a-f]{40})$/;

export const CHECK_NAME = 'Capy Cross-Family Review';

/**
 * @param {any} event
 * @param {{ gh?: typeof runGh, repository?: string }} [deps]
 */
export async function resolvePrContextFromEvent(event, deps = {}) {
  const { gh = runGh, repository } = deps;
  const repoFull = repository ?? process.env.GITHUB_REPOSITORY;
  if (!repoFull?.includes('/')) {
    throw new Error('GITHUB_REPOSITORY is required');
  }
  const [owner, repo] = repoFull.split('/');

  if (event.merge_group?.head_sha) {
    const headRef =
      event.merge_group.head_ref ?? event.merge_group.head_branch ?? '';
    const frontMatch = QUEUE_FRONT_RE.exec(headRef);
    const front = frontMatch ? { prNumber: Number(frontMatch[1]) } : null;
    if (!front?.prNumber) {
      throw new Error(
        `merge_group head_ref is not a queue front branch: ${headRef || '(empty)'}`
      );
    }
    const pr = await fetchPullRequest(owner, repo, front.prNumber, gh);
    return prContext(owner, repo, pr);
  }

  const pull = event.pull_request ?? event.review?.pull_request;
  if (pull?.number) {
    return prContext(owner, repo, pull);
  }

  if (event.issue?.number && event.issue?.pull_request) {
    const pr = await fetchPullRequest(owner, repo, event.issue.number, gh);
    return prContext(owner, repo, pr);
  }

  return null;
}

function prContext(owner, repo, pr) {
  return {
    owner,
    repo,
    prNumber: pr.number,
    headSha: pr.head?.sha ?? '',
    pr: {
      number: pr.number,
      body: pr.body ?? '',
      headRefName: pr.head?.ref ?? '',
      authorLogin: pr.user?.login ?? '',
    },
  };
}

async function ghJson(gh, args, label) {
  const result = await gh(args, { priority: 'merge' });
  if (result.code !== 0) {
    throw new Error(`${label} failed: ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout);
}

async function fetchPullRequest(owner, repo, number, gh) {
  return ghJson(
    gh,
    ['api', `repos/${owner}/${repo}/pulls/${number}`],
    `GitHub pulls/${number}`
  );
}

async function fetchHeadCommitMessage(owner, repo, sha, gh) {
  const result = await gh(
    ['api', `repos/${owner}/${repo}/commits/${sha}`, '--jq', '.commit.message'],
    { priority: 'merge' }
  );
  if (result.code !== 0) return '';
  return result.stdout.trim();
}

function flattenPages(parsed) {
  if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0])) {
    return parsed.flat();
  }
  return Array.isArray(parsed) ? parsed : [];
}

async function fetchPrReviews(owner, repo, number, gh) {
  return flattenPages(
    await ghJson(
      gh,
      [
        'api',
        `repos/${owner}/${repo}/pulls/${number}/reviews`,
        '--paginate',
        '--slurp',
      ],
      `GitHub pulls/${number}/reviews`
    )
  );
}

async function fetchIssueComments(owner, repo, number, gh) {
  return flattenPages(
    await ghJson(
      gh,
      [
        'api',
        `repos/${owner}/${repo}/issues/${number}/comments`,
        '--paginate',
        '--slurp',
      ],
      `GitHub issues/${number}/comments`
    )
  );
}

/**
 * @param {object} [options]
 */
export async function runCapyCrossFamilyReviewGate(options = {}) {
  const gh = options.gh ?? runGh;
  let ctx = options.context;
  if (!ctx) {
    const eventPath = process.env.GITHUB_EVENT_PATH;
    if (!eventPath) {
      throw new Error('GITHUB_EVENT_PATH or options.context is required');
    }
    const event = JSON.parse(readFileSync(eventPath, 'utf8'));
    ctx = await resolvePrContextFromEvent(event, { gh });
  }
  if (!ctx) {
    throw new Error('Could not resolve pull request from GitHub event');
  }

  const commitMessage =
    options.commitMessage ??
    (await fetchHeadCommitMessage(ctx.owner, ctx.repo, ctx.headSha, gh));
  const reviews =
    options.reviews ??
    (await fetchPrReviews(ctx.owner, ctx.repo, ctx.prNumber, gh));
  const comments =
    options.comments ??
    (await fetchIssueComments(ctx.owner, ctx.repo, ctx.prNumber, gh)).map(
      comment => ({
        body: comment.body ?? '',
        authorLogin: comment.user?.login ?? '',
        createdAt: comment.created_at ?? '',
        updatedAt: comment.updated_at ?? '',
      })
    );

  const result = evaluateCrossFamilyLaneAdmission({
    pr: ctx.pr,
    headSha: ctx.headSha,
    commitMessage,
    comments,
    reviews,
  });
  console.log(JSON.stringify({ check: CHECK_NAME, ...result }, null, 2));
  if (!result.allowed) {
    process.stderr.write(`${CHECK_NAME}: blocked: ${result.reason}\n`);
  }
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCapyCrossFamilyReviewGate()
    .then(result => {
      if (!result.allowed) process.exitCode = 1;
    })
    .catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
}
