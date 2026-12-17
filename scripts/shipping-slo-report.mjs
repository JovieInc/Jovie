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
 * @queue-drift-baseline {"baseline":"docs/metrics/shipping-slo-baseline.json","semantic":"unreviewed"}
 * Raw input shape (produced by `collect` / consumed by `report`):
 *   { collectedAt, runs: {pull_request:[], merge_group:[], main:[]},
 *     mergedPrs: [{number,title,headRefName,createdAt,mergedAt,mergeCommitSha}],
 *     ciGateEvidence: { basis, collectedAt, cohorts },
 *     timelines: { <prNumber>: [{type, at}] },
 *     stages: { releaseReceipts, prs, sources } }
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBlogPublishLatency,
  findBlogQualificationRun,
  isStrictBlogContentPr,
} from './lib/blog-publish-latency.mjs';
import { readCiContext } from './lib/ci-context.mjs';
import {
  ciGateSnapshot,
  readCiGateEvidence,
  summarizeCiGateEvidence,
} from './lib/ci-gate-timing.mjs';
import { ciRoundsMetrics, flattenCiRounds } from './lib/ci-rounds.mjs';
import { formatBiomeJson } from './lib/format-biome-json.mjs';
import { collectManualJumpReceipts } from './lib/manual-queue-jump-receipts.mjs';
import { summarizeManualQueueJumps } from './lib/manual-queue-jumps.mjs';
import { digestBlock } from './lib/merge-queue-speed.mjs';
import { snapshotSummary as queueEjectionSummary } from './lib/queue-ejection-ledger.mjs';
import {
  appendDailyHistory,
  buildGistSloBlock,
  doraGistBlock,
  doraMetrics,
  evaluateShippingSlo,
  flattenDora,
  flattenMetrics,
  lanesFlowBlock,
  leadTimeByLane,
  leadTimeByProvider,
  mergeQueueStats,
  prLane,
  productionLag,
  ratchetBaseline,
  remediationStats,
  throughputTrend,
  validateBaseline,
} from './lib/shipping-slo.mjs';
import { buildSnapshotFreshness } from './lib/shipping-slo-freshness.mjs';
import { markdownSummary } from './lib/shipping-slo-markdown.mjs';

export {
  markdownSummary,
  stageMarkdown,
} from './lib/shipping-slo-markdown.mjs';

import { collectStageRaw } from './lib/stage-collect.mjs';
import { deriveReleaseClocks, deriveStageEvents } from './lib/stage-derive.mjs';
import {
  buildStageSummary,
  compactStageTimings,
  computeStageTimings,
  validateStageManifest,
} from './lib/stage-events.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const BASELINE_PATH = resolve(
  REPO_ROOT,
  'docs/metrics/shipping-slo-baseline.json'
);
const LATEST_PATH = resolve(REPO_ROOT, 'docs/metrics/shipping-slo-latest.json');
const ESCAPES_PATH = resolve(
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
  // callers' catch blocks silently dropped timelines and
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
 * no blog qualification jobs). Slurp the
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
  }

  return {
    collectedAt: new Date().toISOString(),
    workflows,
    days,
    runs,
    mergedPrs,
    timelines,
  };
}

/** Raw input → metrics → flat values → evaluation. Pure after collection. */
export function buildReport(
  raw,
  baseline,
  {
    now = Date.now(),
    stageManifest = null,
    ciCapacity = null,
    mergeQueueSpeed = null,
    collectionId = null,
    lanesView = null,
    previousCiGateTiming = null,
    queueEjection = null,
    previousSnapshotAt = null,
    event = null,
    unavailableSources = [],
  } = {}
) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const collectionUnavailableSources = [...unavailableSources];
  if (
    !Number.isFinite(queueEjection?.queue_ejection_recurring_class_count) ||
    queueEjection?.deferred
  ) {
    if (!collectionUnavailableSources.includes('queue-ejection-ledger'))
      collectionUnavailableSources.push('queue-ejection-ledger');
  }
  const weekMs = 7 * 86_400_000;
  const sinceMs = nowMs - weekMs;

  const prRuns = [...(raw.runs?.pull_request ?? [])];
  const ci = summarizeCiGateEvidence(raw.ciGateEvidence, nowMs);
  const merged = raw.mergedPrs ?? [];
  const { covered, clocks } = deriveReleaseClocks(raw.stages, nowMs);
  const metrics = {
    ci,
    mergeQueue: mergeQueueStats(
      Object.values(raw.timelines ?? {}),
      sinceMs,
      nowMs
    ),
    leadTime: leadTimeByLane(merged, sinceMs, nowMs),
    leadTimeByProvider: leadTimeByProvider(merged, sinceMs, nowMs),
    remediation: remediationStats({
      prRuns,
      mainRuns: raw.runs?.main ?? [],
      promoteHolds: raw.promoteHolds ?? [],
      sinceMs,
      nowMs,
    }),
    productionLag: {
      ...productionLag(merged, covered, sinceMs, nowMs),
      clocks,
    },
    ciRounds: ciRoundsMetrics(prRuns, merged, { sinceMs, nowMs }),
    throughput: throughputTrend(merged, nowMs, {
      verifiedPredicate: p => {
        const at = Date.parse(covered.get(p?.mergeCommitSha)?.verified);
        return at >= Date.parse(p?.mergedAt) && at <= nowMs;
      },
    }),
  };
  // DORA keys from the controller runs the stage collector already reads.
  // A snapshot taken before unsuccessful runs were kept would undercount
  // failed deployments, so it reads as not measured rather than as healthy.
  const controllers = raw.stages?.controllers;
  metrics.dora = doraMetrics({
    runs: controllers
      ? [
          ...(controllers.production ?? []),
          ...(controllers.productionUnsuccessful ?? []),
        ]
      : undefined,
    mergedPrs: merged,
    sinceMs,
    nowMs,
    controllerSource: raw.stages?.sources?.['github-controller'] ?? null,
    missing:
      controllers && !Array.isArray(controllers.productionUnsuccessful)
        ? 'unsuccessful production controller runs not collected'
        : null,
  });
  const blogPublishLatency = buildBlogPublishLatency(raw);

  // Top offenders for regression-issue bodies: slowest PRs by lead time and
  // slowest successful gate runs in the window.
  const leadTimeRows = merged
    .filter(p => p.mergedAt && Date.parse(p.mergedAt) >= sinceMs)
    .map(p => ({
      number: p.number,
      title: p.title,
      lane: prLane(p),
      leadTimeSeconds:
        (Date.parse(p.mergedAt) - Date.parse(p.createdAt)) / 1000,
    }))
    .filter(r => Number.isFinite(r.leadTimeSeconds) && r.leadTimeSeconds > 0)
    .sort((a, b) => b.leadTimeSeconds - a.leadTimeSeconds)
    .slice(0, 5);
  const slowRuns = Object.values(ci)
    .flatMap(cohort => cohort.successful)
    .map(row => ({ id: row.runId, ...row }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);

  /** @type {Record<string, any>} */
  const flat = {
    ...flattenMetrics(metrics),
    ...flattenCiRounds(metrics.ciRounds),
    ...flattenDora(metrics.dora),
  };
  if (clocks.state === 'unknown') {
    flat['production_lag.merged_to_verified.p95'] = null;
    flat['throughput.verified_per_day'] = null;
  }
  flat.throughput_wow_growth = metrics.throughput.wowGrowth;
  flat.throughput_growth_trend = metrics.throughput.growthTrend;
  // Queue-ejection ledger (TIM-239): the recurring-class count rides the
  // same snapshot; unread or deferred data stays null, never zero.
  flat['queue_ejection.recurring_class_count'] =
    Number.isFinite(queueEjection?.queue_ejection_recurring_class_count) &&
    !queueEjection?.deferred
      ? queueEjection.queue_ejection_recurring_class_count
      : null;

  // PRs/hour from the last 24h and the last 7d windows — a finer-grain
  // throughput signal for the daily history row.
  const countMergedBetween = (lo, hi) =>
    merged.filter(p => {
      const at = p?.mergedAt ? Date.parse(p.mergedAt) : NaN;
      return Number.isFinite(at) && at >= lo && at <= hi;
    }).length;
  const prsPerHour = {
    last24h: countMergedBetween(nowMs - 86_400_000, nowMs) / 24,
    from7d: countMergedBetween(sinceMs, nowMs) / (7 * 24),
  };

  const stageTimings =
    raw.stages && stageManifest
      ? computeStageTimings(
          deriveStageEvents(raw.stages, stageManifest),
          stageManifest,
          {
            now: nowMs,
            sources: raw.stages.sources ?? {},
            external: raw.stages.external ?? {},
          }
        )
      : null;
  const gateTiming = ciGateSnapshot(
    ci,
    raw.ciGateEvidence,
    previousCiGateTiming,
    nowMs
  );
  const manualJumps = summarizeManualQueueJumps(raw.manualJumpReceipts, nowMs);
  flat.manual_queue_jumps_per_hour =
    manualJumps?.manual_queue_jumps_per_hour ?? null;
  const evaluation = evaluateShippingSlo(flat, baseline, {
    ciGateHistory: gateTiming.daily.slice(0, -1),
  });
  if (manualJumps?.peakHourlyCount24h > 0) {
    evaluation.regressions.push({
      key: 'manual_queue_jumps_per_hour',
      kind: 'manual_queue_jumps',
      baseline: 0,
      observed: manualJumps.peakHourlyCount24h,
      changeFraction: null,
    });
  }
  const gistSlo = buildGistSloBlock(flat, evaluation, { now: nowMs });
  // Freshness rides with the snapshot it describes, next to `at`: a reader that
  // only sees the committed JSON can still tell a live run from a cancelled one.
  gistSlo.freshness = buildSnapshotFreshness({
    collectedAt: new Date(nowMs).toISOString(),
    previousCollectedAt: previousSnapshotAt,
    collectionId,
    event,
    unavailableSources: collectionUnavailableSources,
  });
  gistSlo.manualQueueJumps = manualJumps;
  // Recurring queue-ejection signature classes (queue-ejection-ledger.mjs),
  // same trimmed-block pattern as testQuality: full classes live in
  // docs/metrics/queue-ejection-latest.json.
  if (queueEjection)
    gistSlo.queueEjection = queueEjectionSummary(queueEjection);
  gistSlo.ciGateTiming = gateTiming;
  gistSlo.leadTimeByProvider = metrics.leadTimeByProvider;
  gistSlo.productionClocks = clocks;
  if (stageTimings) gistSlo.stages = buildStageSummary(stageTimings);
  // DORA four keys and per-lane flow in the one central snapshot. The lanes
  // block is filled from the lanes doctor's view (work_lane.py `view()`).
  gistSlo.dora = doraGistBlock(metrics.dora, flat);
  gistSlo.lanes = lanesFlowBlock(lanesView, { nowMs });
  // Escape tracking (scripts/review-escapes.mjs) writes its snapshot before
  // this report runs; Summer reads it through the same lanes status feed.
  if (existsSync(ESCAPES_PATH)) {
    try {
      const {
        windowDays,
        mergedPrs,
        escapedPrs,
        escapeRate,
        byLayer,
        guardRate,
      } = JSON.parse(readFileSync(ESCAPES_PATH, 'utf8'));
      gistSlo.escapes = {
        windowDays,
        mergedPrs,
        escapedPrs,
        escapeRate,
        byLayer,
        guardRate,
      };
    } catch {
      // A malformed escape snapshot must not fail the SLO report.
    }
  }

  // Hosted-runner capacity (scripts/ci-capacity-slo.mjs): queue wait p50/p95
  // and control-plane job-minutes/hour, with the p95 > 120s alarm flag.
  if (ciCapacity) gistSlo.ciCapacity = ciCapacity;
  // Merge-queue speed (scripts/merge-queue-speed.mjs): merges/h, group
  // success and merge-group p50 for Summer's digest.
  const mqDigest = digestBlock(mergeQueueSpeed, { now: nowMs, collectionId });
  if (mqDigest) gistSlo.mergeQueueSpeed = mqDigest;

  // Test-quality loop (mutation score per surface, survivors killed, test minutes,
  // flake budget) so Summer reads it with the rest of the Shipping SLO feed.
  try {
    const tq = JSON.parse(
      readFileSync(
        resolve(REPO_ROOT, 'docs/metrics/test-quality-latest.json'),
        'utf8'
      )
    );
    gistSlo.testQuality = { ...tq, survivorsByModule: undefined };
  } catch {
    // No report published yet.
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date(nowMs).toISOString(),
    windowDays: 7,
    prsPerHour,
    ciCapacity,
    metrics,
    blogPublishLatency,
    flat,
    evaluation: {
      regressions: evaluation.regressions,
      tightenCandidates: evaluation.tightenCandidates,
      flatStall: evaluation.flatStall,
    },
    gistSlo,
    stageTimings,
    sampled: {
      ciRuns:
        (raw.runs?.pull_request?.length ?? 0) +
        (raw.runs?.merge_group?.length ?? 0) +
        (raw.runs?.main?.length ?? 0),
      mergedPrs: merged.length,
      timelines: Object.keys(raw.timelines ?? {}).length,
      deployments:
        raw.stages?.releaseReceipts?.attempts.filter(row => row.promotion)
          .length ?? null,
      productionVerifications:
        raw.stages?.releaseReceipts?.attempts.filter(row => row.verification)
          .length ?? null,
      productionControllerRuns: controllers
        ? (controllers.production?.length ?? 0) +
          (controllers.productionUnsuccessful?.length ?? 0)
        : null,
      blogContentPrs: blogPublishLatency.sampleCount,
    },
    offenders: { slowestPrs: leadTimeRows, slowestCiRuns: slowRuns },
  };
}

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

  const readOptionalJson = filePath => {
    try {
      return JSON.parse(readFileSync(filePath, 'utf8'));
    } catch {
      return null;
    }
  };
  const readOptionalSnapshot = file =>
    readOptionalJson(resolve(REPO_ROOT, 'docs/metrics', file));
  const ciCapacity = readOptionalSnapshot('ci-capacity-latest.json');
  const mergeQueueSpeed = readOptionalSnapshot('merge-queue-speed-latest.json');
  // Written by the queue-ejection step earlier in this same measure job.
  const queueEjection = process.env.QUEUE_EJECTION_SNAPSHOT_PATH
    ? readOptionalJson(process.env.QUEUE_EJECTION_SNAPSHOT_PATH)
    : readOptionalSnapshot('queue-ejection-latest.json');
  // Lanes doctor view ({team: {at, lanes}}), written where the doctor runs.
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
  const previousSnapshot = inputPath
    ? null
    : readOptionalSnapshot('shipping-slo-latest.json');
  const previousCiGateTiming = previousSnapshot?.ciGateTiming ?? null;
  const { runId, runAttempt, eventName } = readCiContext(process.env);
  // A source that failed or was skipped leaves its section out of the snapshot;
  // naming those here is what makes a partial collection visible instead of
  // reading as a quiet zero.
  const unavailableSources = [];
  if (!raw.stages) unavailableSources.push('stage-timings');
  if (!existsSync(ESCAPES_PATH)) unavailableSources.push('review-escapes');
  if (!ciCapacity) unavailableSources.push('ci-capacity');
  if (!mergeQueueSpeed) unavailableSources.push('merge-queue-speed');
  const report = buildReport(raw, baseline, {
    stageManifest,
    ciCapacity,
    mergeQueueSpeed,
    collectionId: runId ? `${runId}/${runAttempt ?? '1'}` : null,
    lanesView,
    previousCiGateTiming,
    queueEjection,
    previousSnapshotAt: previousSnapshot?.at ?? null,
    event: eventName || null,
    unavailableSources,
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

  // Annotations only: a stale or partial collection never changes the exit
  // code, it just stops being silent in the run log.
  const { freshness } = report.gistSlo;
  if (freshness.gapExceededStaleAfter)
    console.error(
      `::warning::The previous shipping-slo snapshot was ${(freshness.gapSeconds / 3600).toFixed(1)}h old when this run replaced it, past the ${freshness.staleAfterSeconds / 3600}h publisher contract: a scheduled run published nothing (a cancelled run writes no snapshot).`
    );
  if (freshness.collection.status === 'partial')
    console.error(
      `::warning::Partial shipping-slo collection: ${freshness.collection.unavailableSources.join(', ')} unavailable; those sections are absent from the snapshot, not zero.`
    );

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
