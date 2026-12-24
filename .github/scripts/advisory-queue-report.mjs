// Decide the merge-queue Storybook repair report after the queue CI run
// finishes. A missing or incomplete jobs list neither files nor resolves.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { advisoryReportFromJobs } from './merge-group-proof.mjs';

const PAGE_LIMIT = 4;

/**
 * Read one attempt's jobs. Incomplete, unreadable, or over-cap lists are not
 * complete, so the caller must not resolve an open issue from them.
 * @param {{
 *   repository: string,
 *   runId: string | number,
 *   runAttempt: string | number,
 *   token: string,
 *   apiUrl?: string,
 *   fetchImpl?: typeof fetch,
 * }} input
 */
export async function readQueueRunJobs({
  repository,
  runId,
  runAttempt,
  token,
  apiUrl = 'https://api.github.com',
  fetchImpl = fetch,
}) {
  if (!/^[1-9][0-9]*$/.test(String(runId)))
    return { jobs: [], complete: false };
  if (!/^[1-9][0-9]*$/.test(String(runAttempt))) {
    return { jobs: [], complete: false };
  }
  const jobs = [];
  let total;
  const base = apiUrl.replace(/\/$/, '');
  for (let page = 1; page <= PAGE_LIMIT; page += 1) {
    const response = await fetchImpl(
      `${base}/repos/${repository}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100&page=${page}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      }
    );
    if (!response.ok) return { jobs: [], complete: false };
    const payload = await response.json();
    if (
      !Array.isArray(payload?.jobs) ||
      !Number.isSafeInteger(payload.total_count) ||
      payload.total_count < 0 ||
      (total !== undefined && total !== payload.total_count)
    ) {
      return { jobs: [], complete: false };
    }
    total = payload.total_count;
    jobs.push(...payload.jobs);
    if (jobs.length === total) return { jobs, complete: true };
    if (jobs.length > total || payload.jobs.length < 100) {
      return { jobs: [], complete: false };
    }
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
      apiUrl: process.env.GITHUB_API_URL || 'https://api.github.com',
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
