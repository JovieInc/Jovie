#!/usr/bin/env node
// Queue-ejection recurring-signature ledger CLI (TIM-239; pure half in
// scripts/lib/queue-ejection-ledger.mjs). Collects the eject evidence that
// already exists — Main Red Eject's structured ejection incidents
// (main-health-incident issues, `queueEntryId`/`headRefOid` markers) and the
// merge-group failure receipts TIM-161 logs — classifies it into recurring
// classes (dedup key: failing check x workflow x path-class), and rides the
// EXISTING shipping-slo snapshot: the block lands in
// docs/metrics/queue-ejection-latest.json + the `queueEjection` block of the
// daily shipping-SLO report. No new service, no new pipeline, no queue
// writes: the queue is read-only to this ledger.
//
//   node scripts/queue-ejection-ledger.mjs collect [--days 14] [--min-prs 3]
//        [--write] [--json <out>] [--file-issues]
//
// `--file-issues` upserts one Linear issue per recurring class through the
// repo's fingerprint-dedup helper (upsertLinearIssueByTitleFingerprint); a
// recurrence updates the same issue instead of refiling.
//
// api-budget: github-app-core 120/hr - one daily shipping-slo run: 8 failed-run pages, <= 40 jobs listings, <= 60 PR file listings, 1 incident page and 1 rate_limit probe, all through the shared client
//
// GitHub budget (Tim, fleet-wide 2026-12-09): every read before the loop goes
// through budgetGuard(), which probes the core budget first and defers the
// whole collection (unknown, never zero — JOV-8082) under the 1,500-call
// reserve. Reads take a one-hour cache where repeats can be served from it.
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCiContext } from './lib/ci-context.mjs';
import { formatBiomeJson } from './lib/format-biome-json.mjs';
import { upsertLinearIssueByTitleFingerprint } from './lib/linear-issue-intake.mjs';
import {
  buildLedgerSnapshot,
  deferredSnapshot,
  EJECTING_WORKFLOWS,
  failedChecksFromJobs,
  ledgerRowsForDate,
  markdownSummary,
  mergeLedgerRows,
  pathClassOf,
  planIssues,
  stageEventsForRun,
} from './lib/queue-ejection-ledger.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const SNAPSHOT_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/queue-ejection-latest.json'
);
const LEDGER_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/queue-ejection-ledger.ndjson'
);

/** Reads stay bounded: the largest recent window stays under these caps. */
export const MAX_FAILED_RUNS = 40;
export const MAX_PRS = 60;
/** Stop under Tim's 1,500-core-call reserve plus this collection's needs. */
export const CORE_RESERVE = 1500;
const RATE_LIMIT_NEED = 120;
/** One issue per recurring class, but a bounded wave per run: the rest recur (deduped) the next day. */
export const MAX_ISSUES_PER_RUN = 5;

function repo() {
  return (
    process.env.GH_REPO || process.env.GITHUB_REPOSITORY || 'JovieInc/Jovie'
  );
}

const API_CLIENT_CLI = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/api-client/cli.ts'
);

/** Every GitHub read goes through the shared client (budget, cache, breaker). */
function gh(args, { cache = false } = {}) {
  return execFileSync(
    'node',
    [
      API_CLIENT_CLI,
      'gh',
      '--priority',
      'poll',
      '--',
      'api',
      ...(cache ? ['--cache', '1h'] : []),
      ...args,
    ],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GH_PAGER: 'cat' },
    }
  );
}

/** Core budget before the read loop; defer (never guess) under the reserve. */
export function coreRemaining() {
  const out = gh(['rate_limit', '--jq', '.resources.core.remaining']);
  const value = Number(String(out).trim());
  return Number.isFinite(value) ? value : null;
}

function budgetGuard() {
  const remaining = coreRemaining();
  if (remaining === null || remaining < CORE_RESERVE + RATE_LIMIT_NEED)
    throw Object.assign(
      new Error(
        `core budget below reserve (${remaining ?? 'unknown'} remaining, reserve ${CORE_RESERVE})`
      ),
      { reason: 'budget-deferred' }
    );
  return true;
}

/** Failed merge-group runs of one ejecting workflow inside the window. */
export function fetchFailedRuns({ workflow, sinceIso }) {
  // The runs endpoint keys on the workflow file name, not its path.
  const file = workflow.split('/').pop();
  const pages = [];
  for (let page = 1; page <= 2; page += 1) {
    let json;
    try {
      json = gh(
        [
          `repos/${repo()}/actions/workflows/${file}/runs` +
            `?event=merge_group&status=failure&created=>=${encodeURIComponent(sinceIso)}` +
            `&per_page=100&page=${page}`,
          '--jq',
          '[.workflow_runs[] | {id, branch: .head_branch, sha: .head_sha, created: .created_at, url: .html_url}]',
        ],
        { cache: true }
      );
    } catch {
      break;
    }
    const runs = JSON.parse(json);
    pages.push(...(Array.isArray(runs) ? runs : []));
    if (!Array.isArray(runs) || runs.length < 100) break;
  }
  return pages;
}

/** Changed-path class per source PR (memoized per collection). */
export function makeFilesByPr() {
  const cache = new Map();
  return pr => {
    if (cache.has(pr)) return cache.get(pr);
    let cls = null;
    try {
      const files = JSON.parse(
        gh(
          [
            `repos/${repo()}/pulls/${pr}/files?per_page=100`,
            '--jq',
            '[.[] | .filename]',
          ],
          { cache: true }
        )
      );
      cls = pathClassOf(
        (Array.isArray(files) ? files : []).map(filename => ({ filename }))
      );
    } catch {
      cls = null; // unreadable files stay unknown, never zero
    }
    cache.set(pr, cls);
    return cls;
  };
}

/** Open Main Red Eject incident issues = the ejected entries the sensor filed. */
export function fetchEjectedPrs() {
  const issues = JSON.parse(
    gh(
      [
        `repos/${repo()}/issues?labels=main-health-incident&state=all&per_page=100`,
        '--jq',
        '[.[] | {number, title, created: .created_at}]',
      ],
      { cache: true }
    )
  );
  const rows = Array.isArray(issues) ? issues : [];
  return rows.filter(row => /queue head #\d+/.test(String(row.title)));
}

/** All read I/O for one collection. Throwing = deferred, not partial data. */
export function collectReceipts({ days, minPrs }) {
  budgetGuard();
  const sinceMs = Date.now() - days * 86_400_000;
  const sinceIso = new Date(sinceMs).toISOString();
  const receipts = [];
  const prs = new Set();
  for (const workflow of EJECTING_WORKFLOWS) {
    let runs = [];
    try {
      runs = fetchFailedRuns({ workflow, sinceIso });
    } catch (error) {
      if (error.reason === 'budget-deferred') throw error;
      continue; // one workflow's read failure narrows the sample, never fails it
    }
    for (const run of runs.slice(0, MAX_FAILED_RUNS)) {
      const branch = String(run.branch ?? '');
      const prMatch = /pr-(\d+)-[0-9a-f]{40}$/.exec(branch);
      if (!prMatch) continue;
      const pr = Number(prMatch[1]);
      prs.add(pr);
      let checks = [];
      try {
        const jobs = JSON.parse(
          gh(
            [
              `repos/${repo()}/actions/runs/${run.id}/jobs?per_page=100`,
              '--jq',
              '[.jobs[] | {name, conclusion}]',
            ],
            { cache: true }
          )
        );
        checks = failedChecksFromJobs(Array.isArray(jobs) ? jobs : []);
      } catch {
        checks = []; // unknown failing checks, never zero
      }
      receipts.push({
        runId: run.id,
        runUrl: run.url,
        workflow,
        pr,
        sha: run.sha,
        createdAt: run.created,
        checks,
      });
    }
  }
  if (prs.size > MAX_PRS)
    throw Object.assign(
      new Error(`window too large: ${prs.size} PRs exceeds cap ${MAX_PRS}`),
      { reason: 'window-too-large' }
    );
  const filesByPr = {};
  const filesOf = makeFilesByPr();
  for (const pr of prs) filesByPr[pr] = filesOf(pr);
  let ejectedPrsObserved = null;
  try {
    ejectedPrsObserved = fetchEjectedPrs().length;
  } catch {
    ejectedPrsObserved = null;
  }
  return { receipts, filesByPr, ejectedPrsObserved, days, minPrs };
}

async function fileIssuesFor(snapshot, { repo: repoName }) {
  const apiKey = process.env.LINEAR_API_KEY;
  if (!apiKey) {
    console.error(
      '[queue-ejection-ledger] LINEAR_API_KEY missing; skipping issue filing'
    );
    return { filed: [], skipped: 'missing_linear_api_key' };
  }
  const plans = planIssues(snapshot, { repo: repoName });
  const filed = [];
  for (const issue of plans.slice(0, MAX_ISSUES_PER_RUN)) {
    const result = await upsertLinearIssueByTitleFingerprint({
      fingerprint: issue.fingerprint,
      title: issue.title,
      description: issue.description,
      priority: 2,
      createStateName: 'Todo',
      reopenTerminal: true,
      apiKey,
    });
    console.log(
      `[queue-ejection-ledger] ${issue.fingerprint}: ${JSON.stringify({
        ok: result.ok,
        action: result.action,
        id: result.identifier,
        reason: result.reason,
      })}`
    );
    filed.push({ fingerprint: issue.fingerprint, ...result });
  }
  const deferredIssueCount = Math.max(0, plans.length - filed.length);
  if (deferredIssueCount)
    console.log(
      `[queue-ejection-ledger] ${deferredIssueCount} recurring class(es) beyond the per-run cap re-file on the next run (fingerprint dedup holds)`
    );
  return { filed, deferredIssueCount, skipped: null };
}

function argValue(args, flag, fallback) {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : fallback;
}
const hasArg = (args, flag) => args.includes(flag);

/** `file-issues` reads a collected snapshot; no GitHub reads, no refetch. */
async function fileIssuesFromSnapshotPath(snapshotPath, { repo: repoName }) {
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  return fileIssuesFor(snapshot, { repo: repoName });
}

function writeStageEvents(path, rows) {
  if (!path) return;
  writeFileSync(path, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
}

export async function main(args = process.argv.slice(2)) {
  const command = args[0] && !args[0].startsWith('--') ? args[0] : 'collect';
  if (command === 'file-issues') {
    const snapshotPath = argValue(args, '--snapshot', null);
    if (!snapshotPath) {
      console.error(
        '[queue-ejection-ledger] file-issues requires --snapshot <path>'
      );
      process.exitCode = 1;
      return null;
    }
    const result = await fileIssuesFromSnapshotPath(snapshotPath, {
      repo: repo(),
    });
    console.log(
      `[queue-ejection-ledger] filed ${result.filed.length} issue(s)${
        result.skipped ? `, skipped (${result.skipped})` : ''
      }`
    );
    return result;
  }
  if (command !== 'collect') {
    console.error(`[queue-ejection-ledger] unknown command: ${command}`);
    process.exitCode = 1;
    return null;
  }

  const days = Number(argValue(args, '--days', '14'));
  const minPrs = Number(argValue(args, '--min-prs', '3'));
  const write = hasArg(args, '--write');
  const fileIssues = hasArg(args, '--file-issues');
  const jsonOut = argValue(args, '--json', null);
  const stageEventsPath = argValue(args, '--stage-events', null);
  const runContext = {
    ...readCiContext(process.env),
    runUrl:
      process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null,
  };
  const timings = {
    collectStart: Date.now(),
    collectEnd: null,
    classifyStart: null,
    classifyEnd: null,
    fileStart: null,
    fileEnd: null,
    filed: null,
    deferred: false,
  };

  let snapshot;
  try {
    const collected = collectReceipts({ days, minPrs });
    timings.collectEnd = Date.now();
    timings.classifyStart = Date.now();
    snapshot = buildLedgerSnapshot({
      receipts: collected.receipts,
      filesByPr: collected.filesByPr,
      windowDays: days,
      minPrs,
      ejectedPrsObserved: collected.ejectedPrsObserved,
    });
    timings.classifyEnd = Date.now();
  } catch (error) {
    const reason =
      error.reason === 'budget-deferred' || error.reason === 'window-too-large'
        ? `${error.reason}: ${error.message}`
        : `collection failed: ${error.message}`;
    timings.collectEnd = Date.now();
    timings.deferred = true;
    snapshot = deferredSnapshot({ windowDays: days, reason });
    console.error(`[queue-ejection-ledger] deferred: ${reason}`);
  }

  if (write) {
    writeFileSync(SNAPSHOT_PATH, formatBiomeJson(snapshot));
    const rows = ledgerRowsForDate(snapshot, snapshot.at);
    const existing = existsSync(LEDGER_PATH)
      ? readFileSync(LEDGER_PATH, 'utf8').split('\n').filter(Boolean)
      : [];
    writeFileSync(
      LEDGER_PATH,
      `${mergeLedgerRows(existing, rows).join('\n')}\n`
    );
    console.log(
      `[queue-ejection-ledger] wrote ${SNAPSHOT_PATH.replace(REPO_ROOT + '/', '')} + ledger rows`
    );
  }

  if (fileIssues) {
    timings.fileStart = Date.now();
    const result = await fileIssuesFor(snapshot, { repo: repo() });
    timings.fileEnd = Date.now();
    timings.filed = result.skipped ? false : result.filed.length > 0;
    snapshot.issueFiling = result;
  }

  if (stageEventsPath && runContext.runId) {
    writeStageEvents(
      stageEventsPath,
      stageEventsForRun({
        runId: runContext.runId,
        attempt: Number(runContext.runAttempt) || 1,
        runUrl: runContext.runUrl,
        ...timings,
      })
    );
  }

  const summary = markdownSummary(snapshot);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${summary}\n`);

  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(snapshot, null, 2)}\n`);
  return snapshot;
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain)
  main().catch(error => {
    console.error(`[queue-ejection-ledger] ${error?.stack ?? error}`);
    process.exitCode = 1;
  });
