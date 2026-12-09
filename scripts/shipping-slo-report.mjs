#!/usr/bin/env node
/**
 * Shipping SLO ratchet (JOV-6783) — deterministic, GitHub-API-only, zero-token.
 *
 *   node scripts/shipping-slo-report.mjs validate
 *       Validate docs/metrics/shipping-slo-baseline.json. Exit 1 on error.
 *   node scripts/shipping-slo-report.mjs refresh-latest
 *       Regenerate conflicting latest snapshots from origin/main and live
 *       evidence without changing the baseline or its daily history.
 *
 *   node scripts/shipping-slo-report.mjs report [--input raw.json]
 *          [--workflows ci.yml,...] [--days 21] [--write-latest]
 *          [--ratchet] [--json out.json] [--lanes lanes-view.json]
 *       Collect GitHub signals (or read a previously-collected raw snapshot),
 *       compute rolling 7d p50/p95 metrics, evaluate them against the
 *       committed baseline, and print a verdict. Options:
 *         --write-latest  write docs/metrics/shipping-slo-latest.json
 *         --ratchet       tighten the baseline in place when an improvement
 *                         has held >= improvementHoldDays (writes file)
 *         --json <path>   write the full machine-readable report
 *       Exit 0 always on success; the verdict object carries regressions so
 *       the workflow can decide whether to file slo-regression issues.
 *
 * Raw input shape (produced by `collect` / consumed by `report`):
 *   { collectedAt, runs: {pull_request:[], merge_group:[], main:[]},
 *     mergedPrs: [{number,title,headRefName,createdAt,mergedAt,mergeCommitSha}],
 *     ciGateEvidence: { basis, collectedAt, cohorts },
 *     timelines: { <prNumber>: [{type, at}] },
 *     deployments: [{status, createdAt, sha}],
 *     productionVerifications: [{sha, verifiedAt}] }
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findBlogQualificationRun,
  isStrictBlogContentPr,
} from './lib/blog-publish-latency.mjs';
import { readCiGateEvidence } from './lib/ci-gate-timing.mjs';
import { formatBiomeJson } from './lib/format-biome-json.mjs';
import { collectManualJumpReceipts } from './lib/manual-queue-jump-receipts.mjs';
import {
  appendDailyHistory,
  ratchetBaseline,
  validateBaseline,
} from './lib/shipping-slo.mjs';
import { markdownSummary } from './lib/shipping-slo-markdown.mjs';

export {
  markdownSummary,
  stageMarkdown,
} from './lib/shipping-slo-markdown.mjs';

import { buildReport } from './lib/shipping-slo-build-report.mjs';
import {
  readOptionalMetricsSnapshot,
  writeCoreShippingSloCheckpoint,
} from './lib/shipping-slo-latest-io.mjs';
import { collectStageRaw } from './lib/stage-collect.mjs';
import { validateStageManifest } from './lib/stage-events.mjs';
import { compactStageTimings } from './lib/stage-timings-compact.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const BASELINE_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/shipping-slo-baseline.json'
);
const LATEST_PATH = resolve(REPO_ROOT, 'docs/metrics/shipping-slo-latest.json');
const _ESCAPES_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/review-escapes-latest.json'
);
const BLOG_LATENCY_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/blog-publish-latency-latest.json'
);
// CI stopped running on pull_request on 2026-09-29 (#19436, JOV-7844); Source
// Validation is the PR gate, so it feeds the pull_request wall-time and PR
// red→green metrics that otherwise stay null.
const DEFAULT_WORKFLOWS = 'ci.yml,source-validation.yml';
const STAGE_MANIFEST_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/stage-manifest.json'
);
const STAGE_TIMINGS_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/stage-timings-latest.json'
);
const API_CLIENT_CLI = resolve(REPO_ROOT, 'packages/api-client/cli.ts');
const TIMELINE_PR_LIMIT = 80;
const DEPLOYMENT_LIMIT = 60;

function argValue(args, flag, fallback) {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : fallback;
}
const hasArg = (args, flag) => args.includes(flag);

function gh(args, { parseJson = true } = {}) {
  const out = execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GH_PAGER: 'cat' },
  });
  // A streaming --jq filter prints NDJSON; JSON.parse on that threw and the
  // callers' catch blocks silently dropped timelines, deployments and
  // production verifications (null queue-wait and production-lag SLOs).
  return parseJson ? (parseGhOutput(out) ?? []) : out;
}

/** gh prints one JSON document, or NDJSON when a --jq filter streams. */
export function parseGhOutput(out) {
  const text = String(out ?? '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text
      .split('\n')
      .filter(line => line.trim())
      .map(line => JSON.parse(line));
  }
}

/**
 * `gh api --paginate --slurp` rejects `--jq` before sending any request, so
 * those calls always threw and their callers silently fell back (no PR files,
 * no blog qualification jobs, no Production Verified evidence). Slurp the
 * pages and filter in JS instead.
 */
function ghPages(endpoint) {
  const pages = gh(['api', endpoint, '--paginate', '--slurp']);
  return Array.isArray(pages) ? pages : [];
}

function repo() {
  return (
    process.env.GH_REPO || process.env.GITHUB_REPOSITORY || 'JovieInc/Jovie'
  );
}

/** Fetch everything the metric layer needs. All reads, ~150 API calls. */
export function collectRaw({ workflows, days }) {
  const ghRepo = repo();
  const sinceMs = Date.now() - days * 86_400_000;
  const sinceIso = new Date(sinceMs).toISOString();

  const runs = { pull_request: [], merge_group: [], main: [] };
  for (const wf of workflows) {
    for (const [bucket, params] of [
      ['pull_request', `event=pull_request`],
      ['merge_group', `event=merge_group`],
      ['main', `event=push&branch=main`],
    ]) {
      try {
        const page = gh([
          'api',
          `repos/${ghRepo}/actions/workflows/${wf}/runs?created=>=${encodeURIComponent(sinceIso)}&${params}&per_page=100`,
          '--jq',
          '[.workflow_runs[] | {id, event, path, status, conclusion, head_branch, head_sha, created_at, updated_at, run_started_at, run_attempt, prNumbers: [(.pull_requests // [])[].number]}]',
        ]);
        const parsed = typeof page === 'string' ? JSON.parse(page) : page;
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const r of list) runs[bucket].push({ ...r, workflow: wf });
      } catch (error) {
        console.error(
          `[shipping-slo] warn: runs fetch failed for ${wf} (${bucket}): ${error.message}`
        );
      }
    }
  }

  // ~100 merges/day. GitHub search returns at most 1000 hits, so a single
  // `merged:>=` query silently truncated the window (a 300 cap first, then
  // the 1000 search cap), understating merges/day and WoW growth. Query
  // 5-day slices instead; each stays well under the cap.
  const mergedPrs = [];
  const seenPrs = new Set();
  for (let start = sinceMs; start <= Date.now(); start += 5 * 86_400_000) {
    const from = new Date(start).toISOString().slice(0, 10);
    const to = new Date(Math.min(start + 4 * 86_400_000, Date.now()))
      .toISOString()
      .slice(0, 10);
    try {
      const slice = gh([
        'pr',
        'list',
        '--repo',
        ghRepo,
        '--state',
        'merged',
        '--search',
        `merged:${from}..${to}`,
        '--json',
        'number,title,headRefName,headRefOid,createdAt,mergedAt,mergeCommit',
        '--limit',
        '1000',
      ]);
      for (const pr of Array.isArray(slice) ? slice : []) {
        if (seenPrs.has(pr.number)) continue;
        seenPrs.add(pr.number);
        mergedPrs.push({ ...pr, mergeCommitSha: pr.mergeCommit?.oid ?? null });
      }
    } catch (error) {
      console.error(
        `[shipping-slo] warn: merged PR fetch failed for ${from}..${to}: ${error.message}`
      );
    }
  }

  const timelines = {};
  const recent = [...mergedPrs]
    .filter(p => p.mergedAt)
    .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))
    .slice(0, TIMELINE_PR_LIMIT);
  for (const pr of recent) {
    try {
      const events = gh([
        'api',
        `repos/${ghRepo}/issues/${pr.number}/timeline`,
        '--paginate',
        '--jq',
        '.[] | {type: .event, at: (.created_at // .submitted_at)}',
      ]);
      const list = Array.isArray(events) ? events : [events];
      timelines[pr.number] = list.filter(
        e =>
          e &&
          e.at &&
          [
            'added_to_merge_queue',
            'removed_from_merge_queue',
            'merged',
          ].includes(e.type)
      );
    } catch {
      // Timeline is best-effort; missing PRs just reduce queue sample size.
    }

    try {
      pr.files = ghPages(
        `repos/${ghRepo}/pulls/${pr.number}/files?per_page=100`
      )
        .flat()
        .map(file => ({
          filename: file.filename,
          status: file.status,
          previousFilename: file.previous_filename,
        }));
    } catch {
      pr.files = null;
    }
    if (!isStrictBlogContentPr(pr)) continue;

    try {
      const commit = gh([
        'api',
        `repos/${ghRepo}/commits/${pr.headRefOid}`,
        '--jq',
        '{committedAt: .commit.committer.date}',
      ]);
      pr.candidateCreatedAt = commit.committedAt ?? null;
    } catch {
      pr.candidateCreatedAt = null;
    }

    const run = findBlogQualificationRun(
      [...runs.pull_request, ...runs.merge_group],
      pr
    );
    if (run) {
      try {
        const jobs = ghPages(
          `repos/${ghRepo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
        )
          .flatMap(page => page?.jobs ?? [])
          .filter(job => job.name === 'Blog Content Qualification')
          .map(job => ({
            conclusion: job.conclusion,
            startedAt: job.started_at,
            completedAt: job.completed_at,
          }));
        const job = jobs.find(candidate => candidate.conclusion === 'success');
        pr.blogQualificationConfirmedAbsent =
          run.conclusion === 'success' &&
          jobs.every(candidate => candidate.conclusion === 'skipped');
        if (job) {
          pr.blogQualification = {
            ...job,
            retries: Math.max(0, Number(run.run_attempt) - 1),
            runnerSeconds:
              (Date.parse(job.completedAt) - Date.parse(job.startedAt)) / 1000,
            buildSeconds: null,
          };
        }
      } catch {
        // Missing evidence stays unknown, including an unreadable job page.
      }
    }

    try {
      const checks = gh([
        'api',
        `repos/${ghRepo}/commits/${pr.mergeCommitSha}/check-runs?per_page=100`,
        '--jq',
        '[.check_runs[] | select(.name == "Production Verified" and .conclusion == "success") | .completed_at]',
      ]);
      pr.productionVerifiedAt = checks.filter(Boolean).toSorted()[0] ?? null;
    } catch {
      pr.productionVerifiedAt = null;
    }
  }

  const deployments = [];
  try {
    const list = gh([
      'api',
      `repos/${ghRepo}/deployments?environment=production&per_page=${DEPLOYMENT_LIMIT}`,
      '--jq',
      '.[] | {id, sha, created_at}',
    ]);
    const deps = Array.isArray(list) ? list : [list];
    for (const dep of deps.filter(Boolean)) {
      try {
        const statuses = gh([
          'api',
          `repos/${ghRepo}/deployments/${dep.id}/statuses?per_page=10`,
          '--jq',
          '.[] | select(.state == "success") | {created_at}',
        ]);
        const arr = Array.isArray(statuses) ? statuses : [statuses];
        const first = arr
          .map(s => s?.created_at)
          .filter(Boolean)
          .sort()[0];
        if (first)
          deployments.push({
            status: 'success',
            createdAt: first,
            sha: dep.sha,
          });
      } catch {
        // skip unreadable deployment
      }
    }
    deployments.sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
  } catch (error) {
    console.error(
      `[shipping-slo] warn: deployment fetch failed: ${error.message}`
    );
  }

  // Vercel promotes never create GitHub Deployments, so the authoritative
  // "verified" signal is the Production Controller's `Production Verified`
  // job (JOV-8082). Each successful job completion verifies one generation
  // (run head_sha) and every merge that is its ancestor.
  const productionVerifications = [];
  try {
    const list = gh([
      'api',
      `repos/${ghRepo}/actions/workflows/production-controller.yml/runs?created=>=${encodeURIComponent(sinceIso)}&status=completed&per_page=50`,
      '--jq',
      '.workflow_runs[] | select(.conclusion == "success") | {id, head_sha}',
    ]);
    const controllerRuns = (Array.isArray(list) ? list : [list]).filter(
      Boolean
    );
    for (const controllerRun of controllerRuns) {
      try {
        const jobs = ghPages(
          `repos/${ghRepo}/actions/runs/${controllerRun.id}/jobs?per_page=100`
        )
          .flatMap(page => page?.jobs ?? [])
          .filter(
            job =>
              job.name === 'Production Verified' && job.conclusion === 'success'
          )
          .map(job => ({ completedAt: job.completed_at }));
        const first = jobs
          .map(j => j?.completedAt)
          .filter(Boolean)
          .sort()[0];
        if (first)
          productionVerifications.push({
            sha: controllerRun.head_sha ?? null,
            verifiedAt: first,
          });
      } catch {
        // Unreadable job list skips that run; other runs still count.
      }
    }
    productionVerifications.sort(
      (a, b) => Date.parse(a.verifiedAt) - Date.parse(b.verifiedAt)
    );
  } catch (error) {
    console.error(
      `[shipping-slo] warn: production-controller fetch failed: ${error.message}`
    );
  }

  return {
    collectedAt: new Date().toISOString(),
    workflows,
    days,
    runs,
    mergedPrs,
    timelines,
    deployments,
    productionVerifications,
  };
}

/** Raw input → metrics → flat values → evaluation. Pure after collection. */
export { buildReport } from './lib/shipping-slo-build-report.mjs';

async function collectCurrentRaw(options) {
  const raw = collectRaw(options);
  const token = process.env.STAGE_GH_TOKEN || process.env.GH_TOKEN;
  const ciGateEvidence = await readCiGateEvidence(raw.runs, repo(), token);
  return {
    ...raw,
    ciGateEvidence,
    manualJumpReceipts: await collectManualJumpReceipts(repo()),
  };
}

export async function main(args = process.argv.slice(2)) {
  const command = args[0] && !args[0].startsWith('--') ? args[0] : 'report';

  if (command === 'refresh-latest') {
    execFileSync(
      process.execPath,
      [
        resolve(REPO_ROOT, 'scripts/review-escapes.mjs'),
        'report',
        '--ref',
        'origin/main',
        '--write-latest',
      ],
      { cwd: REPO_ROOT, stdio: 'inherit' }
    );
    return main(['report', '--write-latest', '--no-history', ...args.slice(1)]);
  }

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  const stageManifest = JSON.parse(readFileSync(STAGE_MANIFEST_PATH, 'utf8'));

  if (command === 'validate') {
    const base = validateBaseline(baseline);
    const stages = validateStageManifest(stageManifest);
    const ok = base.ok && stages.ok;
    const errors = [...base.errors, ...stages.errors];
    if (!ok) {
      for (const e of errors) console.error(`[shipping-slo] ✗ ${e}`);
      process.exitCode = 1;
      return;
    }
    console.log('[shipping-slo] ✓ baseline valid');
    return;
  }

  if (command === 'ratchet') {
    // Tighten the baseline from an existing report file (no re-collection).
    const reportPath = argValue(args, '--report', null);
    if (!reportPath) {
      console.error('[shipping-slo] ratchet requires --report <path>');
      process.exitCode = 1;
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    const { next, tightened } = ratchetBaseline(
      baseline,
      report.flat,
      { tightenCandidates: report.evaluation?.tightenCandidates ?? [] },
      { now: report.generatedAt ?? Date.now() }
    );
    writeFileSync(BASELINE_PATH, formatBiomeJson(next));
    console.log(
      tightened.length
        ? `[shipping-slo] baseline tightened: ${tightened.join(', ')}`
        : '[shipping-slo] no held improvements — baseline unchanged'
    );
    return;
  }

  if (command === 'collect') {
    const workflows = String(argValue(args, '--workflows', DEFAULT_WORKFLOWS))
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const days = Number(argValue(args, '--days', '21'));
    const raw = await collectCurrentRaw({ workflows, days });
    const out = argValue(args, '--out', null);
    if (out) writeFileSync(out, JSON.stringify(raw, null, 2));
    else process.stdout.write(JSON.stringify(raw, null, 2));
    return;
  }

  if (command !== 'report') {
    console.error(`[shipping-slo] unknown command: ${command}`);
    process.exitCode = 1;
    return;
  }

  const readOptionalSnapshot = file =>
    readOptionalMetricsSnapshot(REPO_ROOT, file);
  let lanesView = null;
  const lanesPath = argValue(args, '--lanes', null);
  if (lanesPath)
    try {
      lanesView = JSON.parse(readFileSync(lanesPath, 'utf8'));
    } catch (error) {
      console.error(
        `[shipping-slo] warn: lanes view unreadable: ${error.message}`
      );
    }

  const inputPath = argValue(args, '--input', null);
  const raw = inputPath
    ? JSON.parse(readFileSync(inputPath, 'utf8'))
    : await collectCurrentRaw({
        workflows: String(argValue(args, '--workflows', DEFAULT_WORKFLOWS))
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        days: Number(argValue(args, '--days', '21')),
      });

  if (
    !inputPath &&
    !hasArg(args, '--no-stages') &&
    hasArg(args, '--write-latest')
  ) {
    writeCoreShippingSloCheckpoint({
      raw,
      baseline,
      buildReport,
      stageManifest,
      repoRoot: REPO_ROOT,
      lanesView,
      latestPath: LATEST_PATH,
      formatBiomeJson,
      writeFileSync,
    });
  }

  if (!raw.stages && !hasArg(args, '--no-stages') && !inputPath)
    raw.stages = await collectStageRaw({
      gh: ghArgs =>
        execFileSync(
          process.execPath,
          [API_CLIENT_CLI, 'gh', '--priority', 'report', '--', ...ghArgs],
          {
            encoding: 'utf8',
            maxBuffer: 256 * 1024 * 1024,
            env: {
              ...process.env,
              GH_PAGER: 'cat',
              // Read-only token that also covers JovieInc/LogYourBody.
              GH_TOKEN: process.env.STAGE_GH_TOKEN || process.env.GH_TOKEN,
            },
          }
        ),
      manifest: stageManifest,
      repository: repo(),
      days: Number(argValue(args, '--stage-days', '29')),
    });

  const ciCapacity = readOptionalSnapshot('ci-capacity-latest.json');
  const mergeQueueSpeed = readOptionalSnapshot('merge-queue-speed-latest.json');
  const previousCiGateTiming = inputPath
    ? null
    : (readOptionalSnapshot('shipping-slo-latest.json')?.ciGateTiming ?? null);
  const report = buildReport(raw, baseline, {
    stageManifest,
    ciCapacity,
    mergeQueueSpeed,
    lanesView,
    previousCiGateTiming,
    repoRoot: REPO_ROOT,
  });

  let baselineDoc = baseline;
  if (hasArg(args, '--ratchet')) {
    const { next, tightened } = ratchetBaseline(
      baseline,
      report.flat,
      { tightenCandidates: report.evaluation.tightenCandidates },
      { now: report.generatedAt }
    );
    baselineDoc = next;
    writeFileSync(BASELINE_PATH, formatBiomeJson(baselineDoc));
    report.tightened = tightened;
    console.log(
      tightened.length
        ? `[shipping-slo] baseline tightened: ${tightened.join(', ')}`
        : '[shipping-slo] no held improvements — baseline unchanged'
    );
  }

  if (hasArg(args, '--write-latest')) {
    // Keep daily history current even when no ratchet values improve.
    if (!hasArg(args, '--no-history')) {
      baselineDoc = appendDailyHistory(baselineDoc, report, {
        now: Date.parse(report.generatedAt),
      });
      writeFileSync(BASELINE_PATH, formatBiomeJson(baselineDoc));
    }
    writeFileSync(LATEST_PATH, formatBiomeJson(report.gistSlo));
    writeFileSync(
      BLOG_LATENCY_PATH,
      formatBiomeJson(report.blogPublishLatency)
    );
    if (report.stageTimings)
      writeFileSync(
        STAGE_TIMINGS_PATH,
        formatBiomeJson(compactStageTimings(report.stageTimings))
      );
  }

  const jsonOut = argValue(args, '--json', null);
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);

  console.log(markdownSummary(report));
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain)
  main().catch(error => {
    console.error(`[shipping-slo] ${error?.stack ?? error}`);
    process.exitCode = 1;
  });
