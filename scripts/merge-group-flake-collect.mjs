#!/usr/bin/env node
/**
 * In-band merge-group flake collection — JOV-16637.
 *
 * CI already runs on every merge_group. Recording here avoids a second
 * workflow_run fan-out, which would push the trigger budget over its ceiling.
 */
// api-budget: github-app-core 20/hr - one jobs page per merge-group CI completion, plus attempt-1 when run_attempt>1
// api-budget: linear-requests 4/hr - one owner-issue upsert when a protected flake needs a fix issue
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { recordRun } from './lib/flake-ledger.mjs';
import { upsertLinearIssueByTitleFingerprint } from './lib/linear-issue-intake.mjs';
import { classifyMergeGroupFailure } from './lib/merge-group-flake-classify.mjs';

const SHA = /^[a-f0-9]{40}$/;
const FAILED = new Set(['failure', 'timed_out']);

function subjectsFromJobs(jobs) {
  const subjects = [];
  for (const job of jobs ?? []) {
    if (!FAILED.has(job?.conclusion)) continue;
    if (job.name) subjects.push(`job:${job.name}`.slice(0, 200));
    for (const step of job.steps ?? []) {
      if (FAILED.has(step?.conclusion) && step.name)
        subjects.push(`step:${job.name}::${step.name}`.slice(0, 200));
    }
  }
  return [...new Set(subjects)];
}

const API_CLIENT = fileURLToPath(
  new URL('../packages/api-client/cli.ts', import.meta.url)
);

function githubJson(path, token) {
  const stdout = execFileSync(
    process.execPath,
    [API_CLIENT, 'gh', '--priority', 'repair', '--once', '--', 'api', path],
    { encoding: 'utf8', env: { ...process.env, GH_TOKEN: token } }
  );
  return stdout ? JSON.parse(stdout) : {};
}

/**
 * @param {{
 *   event?: { merge_group?: { head_sha?: string, base_sha?: string } },
 *   repository?: string,
 *   token?: string,
 *   runId?: string | number,
 *   runAttempt?: string | number,
 *   outDir?: string,
 *   ledgerPath?: string,
 *   now?: string,
 *   request?: (path: string, token?: string) => Promise<object> | object,
 * }} [input]
 */
export async function collectMergeGroupFlake({
  event,
  repository,
  token,
  runId,
  runAttempt,
  outDir = '.flake-ledger',
  ledgerPath = '.flake-ledger/ledger.json',
  now = new Date().toISOString(),
  request = githubJson,
} = {}) {
  const group = event?.merge_group ?? {};
  const headSha = group.head_sha;
  const baseSha = SHA.test(group.base_sha ?? '') ? group.base_sha : null;
  if (!SHA.test(headSha ?? ''))
    throw new Error('merge_group head_sha required');
  mkdirSync(outDir, { recursive: true });
  const jobsPayload = await request(
    `/repos/${repository}/actions/runs/${runId}/attempts/${runAttempt}/jobs?filter=all&per_page=100`,
    token
  );
  const jobs = jobsPayload.jobs ?? [];
  const failedSubjects = subjectsFromJobs(jobs);
  const conclusion = failedSubjects.length > 0 ? 'failure' : 'success';
  let attempt1Conclusion = null;
  if (Number(runAttempt) > 1) {
    const attempt1 = await request(
      `/repos/${repository}/actions/runs/${runId}/attempts/1`,
      token
    );
    attempt1Conclusion = attempt1.conclusion ?? null;
  }
  const record = {
    workflowPath: '.github/workflows/ci.yml',
    runId: Number(runId),
    runAttempt: Number(runAttempt),
    headSha,
    baseSha,
    conclusion,
    observedAt: now,
    failedSubjects,
  };
  const ledger = existsSync(ledgerPath)
    ? JSON.parse(readFileSync(ledgerPath, 'utf8'))
    : {
        schemaVersion: 'jovie-flake-ledger/v1',
        failures: [],
        flips: [],
        retries: [],
      };
  const recorded = recordRun(ledger, record);
  writeFileSync(ledgerPath, `${JSON.stringify(recorded.ledger, null, 2)}\n`);
  const history = [
    ...(recorded.ledger.failures ?? []).map(row => ({
      headSha: row.headSha,
      subject: row.subject,
      testFile: row.testFile,
      conclusion: 'failure',
    })),
    ...(recorded.ledger.flips ?? []).map(row => ({
      headSha: row.headSha,
      subject: row.subject,
      testFile: row.testFile,
      conclusion: 'success',
      flipped: true,
    })),
  ];
  const classification = classifyMergeGroupFailure({
    ...record,
    attempt1Conclusion,
    laterAttemptConclusion: Number(runAttempt) > 1 ? conclusion : null,
    history,
  });
  writeFileSync(
    resolve(outDir, 'classification.json'),
    `${JSON.stringify(classification, null, 2)}\n`
  );
  writeFileSync(
    resolve(outDir, 'run.json'),
    `${JSON.stringify(record, null, 2)}\n`
  );
  return { record, classification, ledger: recorded.ledger };
}

export async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const result = await collectMergeGroupFlake({
    event,
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
  });
  process.stdout.write(`${JSON.stringify(result.classification, null, 2)}\n`);
  if (result.classification.action === 'quarantine') {
    execFileSync(
      process.execPath,
      [
        'scripts/propose-flip-quarantine.mjs',
        'apply',
        '--ledger',
        '.flake-ledger/ledger.json',
        '--min-flips',
        '1',
      ],
      { stdio: 'inherit' }
    );
  }
  if (result.classification.action === 'fix') {
    const subject =
      result.classification.protectedSubjects[0] ??
      result.classification.subjects[0] ??
      'protected-test';
    await upsertLinearIssueByTitleFingerprint({
      fingerprint: `deflake:fix:${subject}`.slice(0, 80),
      title: `Fix protected flake: ${subject}`,
      description: [
        `Head: ${result.record.headSha}`,
        `Subjects: ${result.classification.subjects.join(', ')}`,
        'Security, payments, login, and checkout tests are never quarantined.',
        `Reason: ${result.classification.reason}`,
      ].join('\n'),
    });
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
