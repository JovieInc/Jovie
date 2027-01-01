#!/usr/bin/env node
/**
 * Required merge gate: cross-family review attestation on agent PRs (JOV-18479).
 *
 * api-budget: github-app-core 120/hr - up to 3 REST reads per evaluation (PR,
 * reviews, issue comments) on pull_request, review, comment, and merge_group.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';
import {
  CHECK_NAME,
  evaluateCrossFamilyReviewGate,
  METRIC_LOG_PREFIX,
} from './lib/cross-family-review.mjs';
import { parseMergeQueueFrontBranch } from './lib/merge-queue-guard.mjs';

export { CHECK_NAME, METRIC_LOG_PREFIX };

/**
 * @param {any} event
 * @param {{ gh?: typeof runGh, repository?: string }} [deps]
 * @returns {Promise<{ owner: string, repo: string, prNumber: number, headSha: string, pr: object } | null>}
 */
export async function resolvePrContextFromEvent(event, deps = {}) {
  const { gh = runGh, repository } = deps;
  const repoFull = repository ?? process.env.GITHUB_REPOSITORY;
  if (!repoFull?.includes('/')) {
    throw new Error('GITHUB_REPOSITORY is required');
  }
  const [owner, repo] = repoFull.split('/');

  if (event.merge_group?.head_sha) {
    const headSha = event.merge_group.head_sha;
    const headRef =
      event.merge_group.head_ref ?? event.merge_group.head_branch ?? '';
    const front = parseMergeQueueFrontBranch(headRef);
    if (!front?.prNumber) {
      throw new Error(
        `merge_group head_ref is not a queue front branch: ${headRef || '(empty)'}`
      );
    }
    const pr = await fetchPullRequest(owner, repo, front.prNumber, gh);
    if (String(pr.head?.sha ?? '').toLowerCase() !== headSha.toLowerCase()) {
      throw new Error(
        `merge_group head_sha ${headSha} does not match PR #${front.prNumber} head ${pr.head?.sha}`
      );
    }
    return {
      owner,
      repo,
      prNumber: front.prNumber,
      headSha,
      pr: {
        number: pr.number,
        body: pr.body ?? '',
        headRefName: pr.head?.ref ?? '',
        authorLogin: pr.user?.login ?? '',
      },
    };
  }

  const pull = event.pull_request ?? event.review?.pull_request;
  if (pull?.number) {
    return {
      owner,
      repo,
      prNumber: pull.number,
      headSha: pull.head?.sha ?? '',
      pr: {
        number: pull.number,
        body: pull.body ?? '',
        headRefName: pull.head?.ref ?? '',
        authorLogin: pull.user?.login ?? '',
      },
    };
  }

  if (event.issue?.number && event.issue?.pull_request) {
    const n = event.issue.number;
    const pr = await fetchPullRequest(owner, repo, n, gh);
    return {
      owner,
      repo,
      prNumber: n,
      headSha: pr.head?.sha ?? '',
      pr: {
        number: pr.number,
        body: pr.body ?? '',
        headRefName: pr.head?.ref ?? '',
        authorLogin: pr.user?.login ?? '',
      },
    };
  }

  return null;
}

async function fetchPullRequest(owner, repo, number, gh) {
  const result = await gh(['api', `repos/${owner}/${repo}/pulls/${number}`], {
    priority: 'merge',
  });
  if (result.code !== 0) {
    throw new Error(
      `GitHub pulls/${number} failed: ${result.stderr || result.stdout}`
    );
  }
  /** @type {{ number?: number, body?: string, head?: { sha?: string, ref?: string }, user?: { login?: string } }} */
  const pr = JSON.parse(result.stdout);
  return pr;
}

async function fetchHeadCommitMessage(owner, repo, sha, gh) {
  const result = await gh(
    ['api', `repos/${owner}/${repo}/commits/${sha}`, '--jq', '.commit.message'],
    { priority: 'merge' }
  );
  if (result.code !== 0) return '';
  return result.stdout.trim();
}

async function fetchPrReviews(owner, repo, number, gh) {
  const result = await gh(
    ['api', `repos/${owner}/${repo}/pulls/${number}/reviews`],
    { priority: 'merge' }
  );
  if (result.code !== 0) {
    throw new Error(
      `GitHub pulls/${number}/reviews failed: ${result.stderr || result.stdout}`
    );
  }
  /** @type {Array<{ state?: string, commit_id?: string, submitted_at?: string, user?: { login?: string }, body?: string }>} */
  const reviews = JSON.parse(result.stdout);
  return reviews;
}

async function fetchIssueComments(owner, repo, number, gh) {
  const result = await gh(
    [
      'api',
      `repos/${owner}/${repo}/issues/${number}/comments`,
      '--paginate',
      '--slurp',
    ],
    { priority: 'merge' }
  );
  if (result.code !== 0) {
    throw new Error(
      `GitHub issues/${number}/comments failed: ${result.stderr || result.stdout}`
    );
  }
  const parsed = JSON.parse(result.stdout);
  if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0])) {
    return /** @type {Array<Array<{ body?: string, user?: { login?: string }, created_at?: string }>>} */ (
      parsed
    ).flat();
  }
  /** @type {Array<{ body?: string, user?: { login?: string }, created_at?: string }>} */
  const rows = Array.isArray(parsed) ? parsed : [];
  return rows;
}

/**
 * @param {object} [options]
 */
export async function runCrossFamilyReviewGate(options = {}) {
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

  const [reviews, issueComments] = await Promise.all([
    options.reviews ?? fetchPrReviews(ctx.owner, ctx.repo, ctx.prNumber, gh),
    options.commentBodies ??
      fetchIssueComments(ctx.owner, ctx.repo, ctx.prNumber, gh).then(rows =>
        rows.map(c => ({
          body: c.body ?? '',
          authorLogin: c.user?.login ?? '',
          createdAt: c.created_at ?? '',
        }))
      ),
  ]);

  const result = evaluateCrossFamilyReviewGate({
    pr: ctx.pr,
    headSha: ctx.headSha,
    commitMessage,
    reviews,
    commentBodies: Array.isArray(options.commentBodies)
      ? options.commentBodies
      : issueComments,
    allowReviewerLogins: options.allowReviewerLogins,
  });

  const metric = {
    schema: METRIC_LOG_PREFIX,
    ok: result.ok,
    mode: result.mode,
    pr: ctx.prNumber,
    headSha: ctx.headSha,
  };
  console.log(`${METRIC_LOG_PREFIX} ${JSON.stringify(metric)}`);
  console.log(JSON.stringify(result, null, 2));

  if (!result.ok) {
    process.stderr.write(
      `${CHECK_NAME}: blocked (${result.mode}): ${result.reason}\n`
    );
    process.exitCode = 1;
  }
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCrossFamilyReviewGate().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
