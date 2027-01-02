#!/usr/bin/env node
// api-budget: github-actions-token 6/hr - resolve producer run for merge-group verify
// Resolve the PR Size Guard run that produced blind A/B receipts for a queued head.

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGh } from '../../packages/api-client/gh.ts';

const WORKFLOW_FILE = 'pr-size-guard.yml';
const ARTIFACT_PREFIX = 'ab-skill-rule-receipts-pr-';

async function ghApiJson(path) {
  const result = await runGh(['api', path], { priority: 'default' });
  if (result.code !== 0) {
    throw new Error(
      `GitHub REST ${path} failed (${result.code}): ${result.stderr || result.stdout}`
    );
  }
  const text = result.stdout.trim();
  return text ? JSON.parse(text) : null;
}

async function resolvePrForHead(head, repo) {
  const pulls = await runGh(
    [
      'api',
      `repos/${repo}/commits/${head}/pulls`,
      '--jq',
      '.[0] | {number, head: .head.sha}',
    ],
    { priority: 'default' }
  );
  if (pulls.code !== 0 || !pulls.stdout.trim()) return null;
  return JSON.parse(pulls.stdout);
}

export async function resolveAbProducerRun({
  head,
  repo = process.env.GITHUB_REPOSITORY,
}) {
  if (!repo || !/^[0-9a-f]{40}$/.test(head)) {
    throw new Error(
      'resolveAbProducerRun needs GITHUB_REPOSITORY and head SHA'
    );
  }
  const pr = await resolvePrForHead(head, repo);
  if (!pr?.number) {
    throw new Error(`no pull request for merge-group head ${head}`);
  }
  const runsPayload = await ghApiJson(
    `repos/${repo}/actions/workflows/${WORKFLOW_FILE}/runs?head_sha=${pr.head}&event=pull_request&status=completed&per_page=20`
  );
  const artifactName = `${ARTIFACT_PREFIX}${pr.number}`;
  for (const run of runsPayload?.workflow_runs ?? []) {
    if (run.conclusion !== 'success') continue;
    const artifactsPayload = await ghApiJson(
      `repos/${repo}/actions/runs/${run.id}/artifacts?per_page=30`
    );
    const row = (artifactsPayload?.artifacts ?? []).find(
      artifact => artifact.name === artifactName && !artifact.expired
    );
    if (row?.id) {
      return {
        prNumber: pr.number,
        prHeadSha: pr.head,
        producerRunId: String(run.id),
        artifactName,
        artifactId: row.id,
      };
    }
  }
  throw new Error(
    `no ${artifactName} artifact on a successful PR Size Guard run for PR #${pr.number}`
  );
}

async function main() {
  const head = process.env.GROUP_HEAD ?? process.argv[2];
  const resolved = await resolveAbProducerRun({ head });
  if (process.env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries({
      pr_number: resolved.prNumber,
      pr_head_sha: resolved.prHeadSha,
      producer_run_id: resolved.producerRunId,
      artifact_name: resolved.artifactName,
    })) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`, 'utf8');
    }
  }
  console.log(JSON.stringify(resolved));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(error => {
    console.log(`::error title=ab-producer::${error.message}`);
    process.exitCode = 1;
  });
}
