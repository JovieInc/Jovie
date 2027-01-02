#!/usr/bin/env node
// api-budget: github-app-core 60/hr - bindings enqueue agent PR reviews and comments
// api-budget: github-app-graphql 60/hr - bindings enqueue agent PR reviewThreads
import { readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';
import { isAgentPullRequest } from './agent-pr-review.mjs';
import {
  evaluateCrossFamilyLaneAdmission,
  evaluateCrossFamilyLaneAdmissionWithEvidence,
  mapGraphqlReviewThreads,
} from './cross-family-lane-admission.mjs';

const THREADS_QUERY =
  'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100){nodes{isResolved isOutdated comments(first:1){nodes{body author{login} originalCommit{oid}}}}}}}}';

function admissionInput(input) {
  return {
    pr: {
      headRefName: String(input.headRefName ?? ''),
      body: String(input.body ?? ''),
      authorLogin: String(input.authorLogin ?? ''),
    },
    headSha: String(input.headRefOid ?? ''),
    comments: input.comments ?? [],
    reviews: input.reviews ?? [],
    reviewThreads: Array.isArray(input.reviewThreadNodes)
      ? mapGraphqlReviewThreads(input.reviewThreadNodes)
      : undefined,
    changedFiles: input.changedFiles,
    inlineComments: input.inlineComments,
  };
}

async function ghJson(args) {
  const done = await runGh(['api', ...args], { priority: 'repair' });
  if (done.code !== 0) return null;
  try {
    return JSON.parse(done.stdout || 'null');
  } catch {
    return null;
  }
}

function flattenPages(payload) {
  if (!Array.isArray(payload)) return [];
  return payload.flat().filter(row => row && typeof row === 'object');
}

const input = JSON.parse(readFileSync(0, 'utf8'));
if (input.reviews != null && input.repo == null) {
  const admission = evaluateCrossFamilyLaneAdmission(admissionInput(input));
  process.stdout.write(`${JSON.stringify(admission)}\n`);
  process.exit(admission.allowed ? 0 : 1);
}
if (
  !isAgentPullRequest({
    headRefName: String(input.headRefName ?? ''),
    authorLogin: String(input.authorLogin ?? ''),
  })
) {
  process.stdout.write(
    `${JSON.stringify({ allowed: true, reason: 'non-agent-pr' })}\n`
  );
  process.exit(0);
}
const repo = String(input.repo ?? '');
const [owner, name] = repo.split('/');
const number = Number(input.number);
const [commentsRaw, reviewsRaw, threadsRaw] = await Promise.all([
  ghJson([
    `repos/${owner}/${name}/issues/${number}/comments`,
    '--paginate',
    '--slurp',
  ]),
  ghJson([
    `repos/${owner}/${name}/pulls/${number}/reviews`,
    '--paginate',
    '--slurp',
  ]),
  ghJson([
    'graphql',
    '-f',
    `query=${THREADS_QUERY}`,
    '-F',
    `owner=${owner}`,
    '-F',
    `name=${name}`,
    '-F',
    `number=${number}`,
  ]),
]);
if (commentsRaw == null || reviewsRaw == null || threadsRaw == null)
  process.exit(1);
const pullRequest = threadsRaw?.data?.repository?.pullRequest;
const admission = await evaluateCrossFamilyLaneAdmissionWithEvidence(
  admissionInput({
    ...input,
    changedFiles: undefined,
    inlineComments: undefined,
    comments: flattenPages(commentsRaw).map(comment => ({
      body: String(comment.body ?? ''),
      authorLogin: String(comment.user?.login ?? ''),
      createdAt: String(comment.created_at ?? ''),
      updatedAt: String(comment.updated_at ?? ''),
    })),
    reviews: flattenPages(reviewsRaw),
    reviewThreadNodes: pullRequest?.reviewThreads?.nodes,
  }),
  `repos/${owner}/${name}/pulls/${number}`,
  path => ghJson([path])
);
process.stdout.write(`${JSON.stringify(admission)}\n`);
process.exit(admission.allowed ? 0 : 1);
