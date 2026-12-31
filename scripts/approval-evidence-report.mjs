#!/usr/bin/env node
/**
 * Shadow report of builder-family evidence and Capy GitHub review evidence.
 * Always exits 0. Never comments, approves, fails a PR, or touches the queue.
 *
 * api-budget: github-actions-token 80/hr - about 8 shadow runs an hour, up to 10 reads each
 * github-token-budget: 10 calls/run - PR, head commit, reviews, check runs, review threads
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGitHubClient } from '../packages/api-client/github.ts';
import { recordBuilderFamily } from './lib/builder-family-record.mjs';
import { readCapyReviewEvidence } from './lib/capy-review-evidence.mjs';

const SHA40 = /^[0-9a-f]{40}$/i;

const THREADS_QUERY = `query($owner:String!, $repo:String!, $number:Int!, $cursor:String) {
  repository(owner:$owner, name:$repo) {
    pullRequest(number:$number) {
      reviewThreads(first:50, after:$cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          isResolved
          comments(first:10) {
            nodes {
              body
              author { ... on Bot { databaseId } ... on User { databaseId } }
              originalCommit { oid }
            }
          }
        }
      }
    }
  }
}`;

async function ghJson(github, path) {
  const response = await github.rest('GET', path);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`GitHub GET ${path} failed: ${response.status}`);
  }
  return response.json();
}

async function ghPages(github, path) {
  const join = path.includes('?') ? '&' : '?';
  return github.paginate(`${path}${join}per_page=100`, { maxPages: 3 });
}

async function readReviewThreads(github, owner, repo, prNumber) {
  const threads = [];
  let cursor = null;
  for (let page = 0; page < 3; page += 1) {
    const data = await github.graphql(THREADS_QUERY, {
      owner,
      repo,
      number: prNumber,
      cursor,
    });
    const connection = data?.repository?.pullRequest?.reviewThreads;
    for (const node of connection?.nodes ?? []) {
      threads.push({
        isResolved: Boolean(node?.isResolved),
        comments: (node?.comments?.nodes ?? []).map(comment => ({
          body: comment?.body ?? '',
          authorDatabaseId: comment?.author?.databaseId ?? null,
          originalCommitOid: comment?.originalCommit?.oid ?? '',
        })),
      });
    }
    if (!connection?.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }
  return threads;
}

export async function collectApprovalEvidence(input) {
  const token = input.token;
  const repo = input.repository;
  const prNumber = input.prNumber;
  const github = input.github ?? createGitHubClient({ token });
  const [owner, name] = String(repo).split('/');
  const pr = await ghJson(github, `repos/${repo}/pulls/${prNumber}`);
  const headSha = String(pr?.head?.sha ?? '').toLowerCase();
  const commit = SHA40.test(headSha)
    ? await ghJson(github, `repos/${repo}/commits/${headSha}`)
    : null;
  const reviews = await ghPages(
    github,
    `repos/${repo}/pulls/${prNumber}/reviews`
  );
  const checkRuns = SHA40.test(headSha)
    ? await ghPages(github, `repos/${repo}/commits/${headSha}/check-runs`)
    : [];
  const threads = await readReviewThreads(github, owner, name, prNumber);

  const builder = recordBuilderFamily({
    headSha,
    gitAuthorName: commit?.commit?.author?.name ?? '',
    gitAuthorEmail: commit?.commit?.author?.email ?? '',
    gitHubAuthorLogin: commit?.author?.login ?? '',
    prBody: pr?.body ?? '',
    commitMessage: commit?.commit?.message ?? '',
    checkRuns,
  });
  const capy = readCapyReviewEvidence({
    reader: 'github-review',
    reviews,
    threads,
    headSha,
  });
  return {
    schema: 'approval-evidence-shadow/v1',
    reportOnly: true,
    approval: false,
    prNumber,
    headSha,
    baseSha: String(pr?.base?.sha ?? '').toLowerCase(),
    builder,
    capy,
  };
}

function writeReport(report, outPath) {
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, json);
  }
  process.stdout.write(json);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const latest = report.capy?.latestExactHead;
    appendFileSync(
      summary,
      [
        '## Approval evidence (shadow, not approval)',
        '',
        `- Head: \`${report.headSha}\``,
        `- Builder family: **${report.builder.family}** (${report.builder.reason})`,
        `- Capy reader: ${report.capy.reader}`,
        `- Capy report: ${report.capy.report ?? 'none'}`,
        `- Latest exact-head Capy review: ${
          latest
            ? `${latest.verdict} on ${latest.commitId} (model ${latest.model}, base ${latest.base})`
            : 'none'
        }`,
        '',
        'This job never fails the PR, comments, approves, or touches the queue.',
        '',
      ].join('\n')
    );
  }
}

async function main() {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
  const repository = process.env.GITHUB_REPOSITORY || '';
  const prNumber = Number(
    process.env.PR_NUMBER || process.env.GITHUB_PR_NUMBER || ''
  );
  const outPath = process.env.APPROVAL_EVIDENCE_OUT || '';
  try {
    if (!token || !repository.includes('/') || !Number.isInteger(prNumber)) {
      writeReport(
        {
          schema: 'approval-evidence-shadow/v1',
          reportOnly: true,
          approval: false,
          error: 'missing-token-repo-or-pr',
          builder: {
            family: 'unknown',
            status: 'unknown',
            reason: 'missing-token-repo-or-pr',
          },
          capy: {
            reader: 'github-review',
            evidenceClass: 'interim',
            approval: false,
            latestExactHead: null,
          },
        },
        outPath
      );
      return;
    }
    const report = await collectApprovalEvidence({
      token,
      repository,
      prNumber,
    });
    writeReport(report, outPath);
  } catch (error) {
    writeReport(
      {
        schema: 'approval-evidence-shadow/v1',
        reportOnly: true,
        approval: false,
        error: error instanceof Error ? error.message : String(error),
        builder: {
          family: 'unknown',
          status: 'unknown',
          reason: 'evidence-read-failed',
        },
        capy: {
          reader: 'github-review',
          evidenceClass: 'interim',
          approval: false,
          latestExactHead: null,
        },
      },
      outPath
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
  process.exit(0);
}
