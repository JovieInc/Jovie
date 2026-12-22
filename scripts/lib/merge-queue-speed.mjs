// Merge-queue speed baseline: the few numbers that decide merge throughput.
// Pure functions; collection lives in scripts/merge-queue-speed.mjs.
//
// Why these numbers (decisions/engineering/compute-autoscaling-strategy-2026-10-31):
// runner capacity is not binding; merge-group failure and cancellation
// rework is. So the feed leads with group success, merges/hour and
// merge-group wall p50, and names the jobs that set the critical path.

import { percentile } from './stats.mjs';

export const SCHEMA = 'jovie-merge-queue-speed/v1';
// Batch-size increases are gated on this (MERGE_QUEUE_STEWARD.md).
export const GROUP_SUCCESS_TARGET = 0.85;

const MAIN_MERGE_FLOOR_PER_HOUR = 8;
const HOUR_MS = 3_600_000;
const sec = (a, b) => (Date.parse(a) - Date.parse(b)) / 1000;
const round = (n, d = 1) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? null
    : Math.round(n * 10 ** d) / 10 ** d;

export function stat(values) {
  const s = values.filter(Number.isFinite);
  return {
    n: s.length,
    p50: round(percentile(s, 50)),
    p95: round(percentile(s, 95)),
  };
}

/** Wall seconds of a completed workflow run (latest attempt start to workflow update; not total retry/rework time). */
export function runWallSeconds(run) {
  if (run.status !== 'completed') return null;
  const start = run.run_started_at ?? run.created_at;
  const s = sec(run.updated_at, start);
  return Number.isFinite(s) && s >= 0 ? s : null;
}

export function outcomeCounts(runs) {
  const counts = { success: 0, failure: 0, cancelled: 0, other: 0 };
  for (const run of runs) {
    if (run.status !== 'completed') continue;
    const key = run.conclusion in counts ? run.conclusion : 'other';
    counts[key] += 1;
  }
  return counts;
}

/**
 * Per-job duration plus how often each job finished last among a successful
 * run's jobs (the job that set the run's wall time).
 * @param {Array<{run: object, jobs: object[]}>} sampled
 */
export function criticalPath(sampled, { top = 6 } = {}) {
  const durations = {};
  const lastCount = {};
  let runs = 0;
  for (const { run, jobs } of sampled) {
    if (run.conclusion !== 'success') continue;
    let last = null;
    for (const job of jobs) {
      if (!job.started_at || !job.completed_at) continue;
      if (job.conclusion === 'skipped') continue;
      const d = sec(job.completed_at, job.started_at);
      if (!Number.isFinite(d) || d < 0) continue;
      (durations[job.name] ??= []).push(d);
      // Summary/ready jobs wait on every lane; skip them when naming the path.
      if (/summary|ready|receipt/i.test(job.name)) continue;
      if (!last || Date.parse(job.completed_at) > Date.parse(last.completed_at))
        last = job;
    }
    if (last) {
      lastCount[last.name] = (lastCount[last.name] ?? 0) + 1;
      runs += 1;
    }
  }
  const rows = Object.entries(durations).map(([name, list]) => ({
    name,
    ...stat(list),
    lastShare: runs ? round((lastCount[name] ?? 0) / runs, 2) : null,
  }));
  // Longest jobs first, then any job that often sets the wall time, so the
  // jobs that end a run are never cut by the top-N of long ones.
  const longest = [...rows]
    .sort((a, b) => (b.p50 ?? 0) - (a.p50 ?? 0))
    .slice(0, top);
  const setters = rows
    .filter(r => (r.lastShare ?? 0) >= 0.1 && !longest.includes(r))
    .sort((a, b) => (b.lastShare ?? 0) - (a.lastShare ?? 0));
  return [...longest, ...setters];
}

/** Runner minutes across sampled runs (all conclusions; rework counts). */
export function runnerMinutes(sampled) {
  let minutes = 0;
  for (const { jobs } of sampled) {
    for (const job of jobs) {
      if (!job.started_at || !job.completed_at) continue;
      const d = sec(job.completed_at, job.started_at) / 60;
      if (Number.isFinite(d) && d > 0) minutes += d;
    }
  }
  return minutes;
}

/** Enqueue-to-merge seconds per PR: last add-to-queue before the merge. */
export function queueWaits(mergedPrs) {
  const waits = [];
  for (const pr of mergedPrs) {
    if (!pr.mergedAt) continue;
    const adds = (pr.enqueuedAt ?? [])
      .filter(t => Date.parse(t) <= Date.parse(pr.mergedAt))
      .sort();
    if (!adds.length) continue;
    waits.push(sec(pr.mergedAt, adds[adds.length - 1]));
  }
  return waits;
}

function mainFirstAdmission(mergedPrs, inventoryComplete) {
  const seconds = [];
  const seen = new Set();
  let merged = 0;
  let withoutNativeEntry = 0;
  let reenteredPrs = 0;
  let unknownPrs = 0;
  let duplicateRows = 0;
  for (const pr of mergedPrs) {
    if (!pr.baseRefName || !Number.isInteger(pr.number)) {
      unknownPrs++;
      continue;
    }
    if (pr.baseRefName !== 'main') continue;
    if (seen.has(pr.number)) {
      duplicateRows++;
      continue;
    }
    seen.add(pr.number);
    merged++;
    const count = pr.admissionCount;
    const first = pr.firstAdmission?.nodes;
    if (count === 0 && first?.length === 0 && pr.enqueuedAt?.length === 0) {
      withoutNativeEntry++;
      continue;
    }
    const elapsed = sec(pr.mergedAt, first?.[0]?.createdAt);
    const latest = pr.enqueuedAt?.at(-1);
    const span = sec(latest, first?.[0]?.createdAt);
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      first?.length !== 1 ||
      !Number.isFinite(elapsed) ||
      !Number.isFinite(span) ||
      span < 0 ||
      span > elapsed ||
      (count === 1 && span !== 0)
    ) {
      unknownPrs++;
      continue;
    }
    seconds.push(elapsed);
    if (count > 1) reenteredPrs++;
  }
  const complete = inventoryComplete && unknownPrs === 0 && duplicateRows === 0;
  return {
    basis:
      'First native ADD through GitHub mergedAt for PRs merged to main during the window. Excludes still-open and closed-unmerged PRs.',
    firstEntryToMergeSeconds: complete
      ? stat(seconds)
      : { n: seconds.length, p50: null, p95: null },
    mergedPrs: merged,
    withoutNativeEntry,
    reenteredPrs,
    unknownPrs,
    duplicateRows,
    complete,
  };
}

function mainMergeThroughput(prs, now, distinctCount, inventoryComplete) {
  const identities = new Map();
  let consistent = true;
  for (const { number, baseRefName, mergedAt } of prs) {
    const at = Date.parse(mergedAt);
    if (
      !Number.isSafeInteger(number) ||
      number < 1 ||
      !baseRefName ||
      !Number.isFinite(at)
    ) {
      consistent = false;
      continue;
    }
    const previous = identities.get(number);
    if (
      previous &&
      (previous.at !== at || previous.baseRefName !== baseRefName)
    )
      consistent = false;
    identities.set(number, { at, baseRefName });
  }
  const complete =
    inventoryComplete && consistent && distinctCount === identities.size;
  const buckets = complete ? Array(24).fill(0) : [];
  for (const { at, baseRefName } of identities.values()) {
    if (
      !complete ||
      baseRefName !== 'main' ||
      at > now ||
      at <= now - 24 * HOUR_MS
    )
      continue;
    buckets[Math.floor((now - at) / HOUR_MS)]++;
  }
  const merged1h = buckets[0] ?? null;
  return {
    complete,
    window: {
      from: new Date(now - 24 * HOUR_MS).toISOString(),
      to: new Date(now).toISOString(),
    },
    floorPerHour: MAIN_MERGE_FLOOR_PER_HOUR,
    merged1h,
    merged24h: complete ? buckets.reduce((a, b) => a + b, 0) : null,
    hourly: {
      n: buckets.length,
      p50: percentile(buckets, 50),
      p90: percentile(buckets, 90),
    },
    signal:
      merged1h === null
        ? 'missing-data'
        : merged1h < MAIN_MERGE_FLOOR_PER_HOUR
          ? 'below-floor'
          : 'at-or-above-floor',
  };
}

/** Group success over trailing windows, so the 85%-for-2h gate is checkable. */
export function successByWindow(runs, nowMs, hoursList = [2, 6, 24]) {
  const out = {};
  for (const h of hoursList) {
    const since = nowMs - h * 3_600_000;
    const c = outcomeCounts(
      runs.filter(
        r =>
          Date.parse(r.created_at) >= since && Date.parse(r.created_at) <= nowMs
      )
    );
    const decided = c.success + c.failure;
    out[`${h}h`] = {
      ...c,
      successRate: decided ? round(c.success / decided, 3) : null,
      successRateInclCancelled:
        decided + c.cancelled
          ? round(c.success / (decided + c.cancelled), 3)
          : null,
    };
  }
  return out;
}

export function summarize({
  prRuns = [],
  groupRuns = [],
  sampledGroupJobs = [],
  mergedPrs = [],
  distinctMergedPrCount = null,
  now = Date.now(),
  windowHours = 24,
  collection = null,
}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const successTimes = runs =>
    runs
      .filter(r => r.conclusion === 'success')
      .map(runWallSeconds)
      .filter(v => v !== null);
  if (!Number.isFinite(windowHours) || windowHours <= 0 || windowHours > 24)
    throw new Error('invalid windowHours');
  const inWindow = t =>
    Date.parse(t) >= nowMs - windowHours * 3.6e6 && Date.parse(t) <= nowMs;
  const windows = successByWindow(groupRuns, nowMs, [
    ...new Set([2, 6, 24, windowHours]),
  ]);
  if (collection?.groupRunsComplete === false) {
    for (const w of Object.values(windows)) {
      w.successRate = null;
      w.successRateInclCancelled = null;
    }
  }
  const windowGroups = groupRuns.filter(r => inWindow(r.created_at));
  const windowPrs = prRuns.filter(r => inWindow(r.created_at));
  const windowMerged = mergedPrs.filter(p => inWindow(p.mergedAt));
  const merges = windowMerged.length;
  const completedGroups = windowGroups.filter(r => r.status === 'completed');
  const groupTimes = successTimes(windowGroups.filter(r => r.run_started_at));
  const sampledCompleted = sampledGroupJobs.filter(
    s => s.run.status === 'completed' && inWindow(s.run.created_at)
  );
  // A deterministic bounded job sample cannot establish total spend.
  const groupMinutes =
    sampledCompleted.length === completedGroups.length
      ? runnerMinutes(sampledCompleted)
      : null;
  const success2h = windows['2h'].successRate;
  return {
    schema: SCHEMA,
    generatedAt: new Date(nowMs).toISOString(),
    windowHours,
    collection,
    criticalPathBasis: 'bounded deterministic sample of latest-attempt jobs',
    timingBasis: 'latest-attempt-start-to-workflow-update',
    runnerMinutesBasis:
      'latest-attempt-jobs; null unless all completed runs and job pages covered',
    prCiSeconds:
      collection?.prRunsComplete === false
        ? { n: windowPrs.length, p50: null, p95: null }
        : stat(successTimes(windowPrs)),
    mergeGroupCiSeconds:
      collection?.groupRunsComplete === false
        ? { n: 0, p50: null, p90: null, p95: null }
        : { ...stat(groupTimes), p90: percentile(groupTimes, 90) },
    untimedSuccessfulGroupRuns:
      completedGroups.filter(r => r.conclusion === 'success').length -
      groupTimes.length,
    groupOutcomes: windows,
    unfinishedGroupRuns:
      collection?.groupRunsComplete === true
        ? windowGroups.length - completedGroups.length
        : null,
    groupSuccessRate: windows[`${windowHours}h`]?.successRate ?? null,
    mergesPerHour:
      collection?.mergedPrsComplete === false
        ? null
        : round(merges / windowHours, 2),
    merges,
    mainMergeThroughput: mainMergeThroughput(
      mergedPrs,
      nowMs,
      distinctMergedPrCount,
      collection?.mergedPrsComplete === true
    ),
    mainFirstAdmission: mainFirstAdmission(
      windowMerged,
      collection?.mergedPrsComplete === true
    ),
    queueWaitSeconds:
      collection?.mergedPrsComplete === false ||
      collection?.queueEventsComplete === false
        ? { n: queueWaits(windowMerged).length, p50: null, p95: null }
        : stat(queueWaits(windowMerged)),
    criticalPath:
      collection?.jobsComplete === false ||
      collection?.groupRunsComplete === false
        ? []
        : criticalPath(
            sampledGroupJobs.filter(s => inWindow(s.run.created_at))
          ),
    mergeGroupRunnerMinutesPerMerge:
      collection?.groupRunsComplete !== false &&
      collection?.mergedPrsComplete !== false &&
      collection?.jobsComplete !== false &&
      sampledCompleted.length === completedGroups.length &&
      groupMinutes !== null &&
      merges
        ? round(groupMinutes / merges)
        : null,
    sampled: {
      prRuns: prRuns.length,
      groupRuns: groupRuns.length,
      groupRunsWithJobs: sampledGroupJobs.length,
      mergedPrs: mergedPrs.length,
    },
    batchSizeGate: {
      target: GROUP_SUCCESS_TARGET,
      success2h,
      eligible: success2h !== null && success2h >= GROUP_SUCCESS_TARGET,
    },
  };
}

/** Digest line for Summer (lanes status gist embeds the slo block). */
export function digestBlock(
  summary,
  { now = Date.now(), collectionId = null } = {}
) {
  const age = now - Date.parse(summary?.generatedAt);
  if (
    summary?.schema !== SCHEMA ||
    summary?.collection?.status !== 'collected' ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 26 * 3_600_000 ||
    (collectionId && summary.collection.collectionId !== collectionId)
  )
    return null;
  return {
    mergesPerHour: summary.mergesPerHour,
    groupSuccessRate: summary.groupSuccessRate,
    groupSuccessRate2h: summary.batchSizeGate?.success2h ?? null,
    mergeGroupP50Seconds: summary.mergeGroupCiSeconds?.p50 ?? null,
    queueWaitP50Seconds: summary.queueWaitSeconds?.p50 ?? null,
    ...(summary.split && {
      split: {
        verifiedMergesPer1000RunnerMinutes:
          summary.split.northStar?.verifiedMergesPer1000RunnerMinutes ?? null,
        failedWorkflows: summary.split.failedWorkflows?.total ?? null,
        failedRequiredGates: summary.split.failedRequiredGates?.total ?? null,
        ejections: summary.split.ejections?.total ?? null,
        invalidatedJobMinutes:
          summary.split.invalidatedWork?.jobMinutes ?? null,
        rootCauses: summary.split.rootCauses?.lowerBound ?? null,
        timeToLandFinalP50Seconds:
          summary.split.timeToLand?.fromFinalAdmissionSeconds?.p50 ?? null,
        greenToQueueP50Seconds: summary.split.greenToQueueSeconds?.p50 ?? null,
      },
    }),
    generatedAt: summary.generatedAt,
  };
}
