#!/usr/bin/env node
/**
 * Shadow report of builder-family evidence and Capy GitHub review evidence.
 * Always exits 0. Never comments, approves, fails a PR, or touches the queue.
 *
 * github-token-budget: 8 calls/run - PR, head commit, reviews, check runs
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { recordBuilderFamily } from './lib/builder-family-record.mjs';
import { readCapyReviewEvidence } from './lib/capy-review-evidence.mjs';

const SHA40 = /^[0-9a-f]{40}$/i;

async function ghJson(path, token) {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'jovie-approval-evidence-shadow',
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub GET ${path} failed: ${response.status}`);
  }
  return response.json();
}

async function ghPages(path, token) {
  const items = [];
  for (let page = 1; page <= 3; page += 1) {
    const join = path.includes('?') ? '&' : '?';
    const chunk = await ghJson(
      `${path}${join}per_page=100&page=${page}`,
      token
    );
    const rows = Array.isArray(chunk) ? chunk : (chunk.check_runs ?? []);
    items.push(...rows);
    if (rows.length < 100) break;
  }
  return items;
}

export async function collectApprovalEvidence(input) {
  const token = input.token;
  const repo = input.repository;
  const prNumber = input.prNumber;
  const pr = await ghJson(`repos/${repo}/pulls/${prNumber}`, token);
  const headSha = String(pr?.head?.sha ?? '').toLowerCase();
  const commit = SHA40.test(headSha)
    ? await ghJson(`repos/${repo}/commits/${headSha}`, token)
    : null;
  const reviews = await ghPages(
    `repos/${repo}/pulls/${prNumber}/reviews`,
    token
  );
  const checkRuns = SHA40.test(headSha)
    ? await ghPages(`repos/${repo}/commits/${headSha}/check-runs`, token)
    : [];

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
