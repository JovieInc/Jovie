import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBlogPublishLatency } from './blog-publish-latency.mjs';
import { ciGateSnapshot, summarizeCiGateEvidence } from './ci-gate-timing.mjs';
import { ciRoundsMetrics, flattenCiRounds } from './ci-rounds.mjs';
import { summarizeManualQueueJumps } from './manual-queue-jumps.mjs';
import { digestBlock } from './merge-queue-speed.mjs';
import {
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
  remediationStats,
  throughputTrend,
} from './shipping-slo.mjs';
import { finalizeShippingSloMeasurement } from './shipping-slo-freshness.mjs';
import { deriveStageEvents } from './stage-derive.mjs';
import { buildStageSummary, computeStageTimings } from './stage-events.mjs';

const MODULE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);

/** Raw input → metrics → flat values → evaluation. Pure after collection. */
export function buildReport(
  raw,
  baseline,
  {
    now = Date.now(),
    stageManifest = null,
    ciCapacity = null,
    mergeQueueSpeed = null,
    lanesView = null,
    previousCiGateTiming = null,
    repoRoot = MODULE_ROOT,
  } = {}
) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const weekMs = 7 * 86_400_000;
  const sinceMs = nowMs - weekMs;

  const prRuns = [...(raw.runs?.pull_request ?? [])];
  const ci = summarizeCiGateEvidence(raw.ciGateEvidence, nowMs);
  const merged = raw.mergedPrs ?? [];
  // Production verification evidence comes from GitHub Deployments, the
  // Production Verified job, and check runs on merge commits.
  const verifiedEvents = [
    ...(raw.deployments ?? []),
    ...(raw.productionVerifications ?? []).map(v => ({
      status: 'success',
      createdAt: v.verifiedAt,
      sha: v.sha,
    })),
    ...merged
      .filter(p => p?.productionVerifiedAt)
      .map(p => ({
        status: 'success',
        createdAt: p.productionVerifiedAt,
        sha: p.mergeCommitSha ?? null,
      })),
  ].filter(e => e && e.status === 'success' && e.createdAt);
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
    productionLag: productionLag(merged, verifiedEvents, sinceMs, nowMs),
    ciRounds: ciRoundsMetrics(prRuns, merged, { sinceMs, nowMs }),
    throughput: throughputTrend(merged, nowMs, {
      verifiedPredicate: p =>
        Boolean(
          p?.mergedAt &&
            verifiedEvents.some(
              e => Date.parse(e.createdAt) >= Date.parse(p.mergedAt)
            )
        ),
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
  // When no verification evidence was collected at all, a 0 is a collector
  // gap, not a throughput signal — null the derived keys so the evaluator
  // skips them instead of filing a phantom >20% regression (JOV-8082).
  if (verifiedEvents.length === 0) {
    flat['production_lag.merged_to_verified.p95'] = null;
    flat['throughput.verified_per_day'] = null;
  }
  flat.throughput_wow_growth = metrics.throughput.wowGrowth;
  flat.throughput_growth_trend = metrics.throughput.growthTrend;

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
  if (stageTimings) {
    // Stage derivation joins each merge to the production generation whose
    // head is at or after its merge commit across the full window; the legacy
    // join only saw the last 50 controller runs and inflated the lag.
    const lag = stageTimings.entities.shipping?.endToEnd?.['merged->verified'];
    if (lag?.['7d']?.n) {
      metrics.productionLag.lag = lag['7d'];
      flat['production_lag.merged_to_verified.p95'] = lag['7d'].p95;
    }
  }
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
  const generatedAt = new Date(nowMs).toISOString();
  const sampled = {
    ciRuns:
      (raw.runs?.pull_request?.length ?? 0) +
      (raw.runs?.merge_group?.length ?? 0) +
      (raw.runs?.main?.length ?? 0),
    mergedPrs: merged.length,
    timelines: Object.keys(raw.timelines ?? {}).length,
    deployments: (raw.deployments ?? []).length,
    productionVerifications: (raw.productionVerifications ?? []).length,
    productionControllerRuns: controllers
      ? (controllers.production?.length ?? 0) +
        (controllers.productionUnsuccessful?.length ?? 0)
      : null,
    blogContentPrs: blogPublishLatency.sampleCount,
  };
  const gistSlo = buildGistSloBlock(flat, evaluation, { now: nowMs });
  gistSlo.manualQueueJumps = manualJumps;
  gistSlo.ciGateTiming = gateTiming;
  gistSlo.leadTimeByProvider = metrics.leadTimeByProvider;
  if (stageTimings) gistSlo.stages = buildStageSummary(stageTimings);
  const { collection } = finalizeShippingSloMeasurement({
    evaluation,
    gistSlo,
    stageTimings,
    generatedAt,
    sampled,
    nowMs,
  });
  // DORA four keys and per-lane flow in the one central snapshot. The lanes
  // block is filled from the lanes doctor's view (work_lane.py `view()`).
  gistSlo.dora = doraGistBlock(metrics.dora, flat);
  gistSlo.lanes = lanesFlowBlock(lanesView, { nowMs });
  // Escape tracking (scripts/review-escapes.mjs) writes its snapshot before
  // this report runs; Summer reads it through the same lanes status feed.
  const escapesPath = resolve(
    repoRoot,
    'docs/metrics/review-escapes-latest.json'
  );
  if (existsSync(escapesPath)) {
    try {
      const {
        windowDays,
        mergedPrs,
        escapedPrs,
        escapeRate,
        byLayer,
        guardRate,
      } = JSON.parse(readFileSync(escapesPath, 'utf8'));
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
  const mqDigest = digestBlock(mergeQueueSpeed, {
    now: nowMs,
    collectionId: process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT || '1'}`
      : null,
  });
  if (mqDigest) gistSlo.mergeQueueSpeed = mqDigest;

  // Test-quality loop (mutation score per surface, survivors killed, test minutes,
  // flake budget) so Summer reads it with the rest of the Shipping SLO feed.
  try {
    const tq = JSON.parse(
      readFileSync(
        resolve(repoRoot, 'docs/metrics/test-quality-latest.json'),
        'utf8'
      )
    );
    gistSlo.testQuality = { ...tq, survivorsByModule: undefined };
  } catch {
    // No report published yet.
  }

  return {
    schemaVersion: 1,
    generatedAt,
    windowDays: 7,
    prsPerHour,
    ciCapacity,
    metrics,
    blogPublishLatency,
    flat,
    collection,
    evaluation: {
      regressions: evaluation.regressions,
      suppressedRegressions: evaluation.suppressedRegressions,
      measurementTrust: evaluation.measurementTrust,
      tightenCandidates: evaluation.tightenCandidates,
      flatStall: evaluation.flatStall,
    },
    gistSlo,
    stageTimings,
    sampled,
    offenders: { slowestPrs: leadTimeRows, slowestCiRuns: slowRuns },
  };
}
