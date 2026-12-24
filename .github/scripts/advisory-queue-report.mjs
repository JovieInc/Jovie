// Decide the merge-queue Storybook repair report after the queue CI run
// finishes. A missing or incomplete jobs list neither files nor resolves.
// api-budget: github-actions-token 40/hr - one finished queue run, up to four job pages, about ten merge-group completions per hour
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createGitHubClient } from '../../packages/api-client/github.ts';
import { advisoryReportFromJobs } from './merge-group-proof.mjs';

const PAGE_LIMIT = 4;

/**
 * Read one attempt's jobs through the GitHub client. Incomplete, unreadable,
 * or over-cap lists are not complete, so the caller must not resolve an open
 * issue from them.
 * @param {{
 *   repository: string,
 *   runId: string | number,
 *   runAttempt: string | number,
 *   token: string,
 *   fetchImpl?: typeof fetch,
 * }} input
 */
export async function readQueueRunJobs({
  repository,
  runId,
  runAttempt,
  token,
  fetchImpl,
}) {
  if (!/^[1-9][0-9]*$/.test(String(runId)))
    return { jobs: [], complete: false };
  if (!/^[1-9][0-9]*$/.test(String(runAttempt))) {
    return { jobs: [], complete: false };
  }
  const github = createGitHubClient({
    token,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    log() {},
  });
  const jobs = [];
  let total;
  try {
    for (let page = 1; page <= PAGE_LIMIT; page += 1) {
      const response = await github.rest(
        'GET',
        `repos/${repository}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100&page=${page}`,
        undefined,
        { priority: 'default', maxAttempts: 1, timeoutMs: 10_000 }
      );
      if (response.status !== 200) return { jobs: [], complete: false };
      const payload = /** @type {{ jobs?: unknown, total_count?: unknown }} */ (
        response.json()
      );
      const pageJobs = payload?.jobs;
      const count = payload?.total_count;
      if (
        !Array.isArray(pageJobs) ||
        typeof count !== 'number' ||
        !Number.isSafeInteger(count) ||
        count < 0 ||
        (total !== undefined && total !== count)
      ) {
        return { jobs: [], complete: false };
      }
      total = count;
      jobs.push(...pageJobs);
      if (jobs.length === total) return { jobs, complete: true };
      if (jobs.length > total || pageJobs.length < 100) {
        return { jobs: [], complete: false };
      }
    }
  } catch {
    return { jobs: [], complete: false };
  }
  return { jobs: [], complete: false };
}

function writeConclusion(conclusion) {
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `conclusion=${conclusion}\n`);
  console.log(`advisory report: ${conclusion}`);
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const runId = process.env.UPSTREAM_RUN_ID ?? '';
  const runAttempt = process.env.UPSTREAM_RUN_ATTEMPT ?? '';
  const token = process.env.GITHUB_TOKEN ?? '';
  if (!repository || !token) {
    writeConclusion('skip');
    return;
  }
  try {
    const listed = await readQueueRunJobs({
      repository,
      runId,
      runAttempt,
      token,
    });
    writeConclusion(advisoryReportFromJobs(listed.jobs, listed));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`advisory report unreadable: ${message}`);
    writeConclusion('skip');
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
