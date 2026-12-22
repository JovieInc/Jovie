// Split merge-queue metrics (JOV-17606). Under HEADGREEN a failed workflow
// is not a failed PR, so these measures stay separate: failed workflows,
// failed required gates, actual ejections, invalidated speculative work and
// de-duplicated failure signatures, plus time to land, green-to-queue latency,
// throughput windows and the north star (verified merges per 1,000
// merge-group runner-minutes). Pure functions; collection lives in
// scripts/merge-queue-speed.mjs. Read-only measurement: nothing here gates.

import { percentile } from './stats.mjs';

export const SPLIT_SCHEMA = 'jovie-merge-queue-split/v1';

const HOUR_MS = 3_600_000;
const MERGE_TOLERANCE_MS = 120_000;
const FAILED = new Set([
  'failure',
  'timed_out',
  'startup_failure',
  'action_required',
]);
const PASSED = new Set(['success', 'neutral', 'skipped']);
// Aggregators only repeat a lower failure (canon/MERGE_QUEUE_STEWARD.md).
const AGGREGATOR =
  /^(?:ci-fast|PR Ready|Product Lane Receipt)$|summary|receipt/i;

const ms = t => Date.parse(t);
const lower = s => String(s ?? '').toLowerCase();
const round = (n, d = 1) =>
  Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null;
const stat = values => {
  const s = values.filter(Number.isFinite);
  return {
    n: s.length,
    p50: round(percentile(s, 50)),
    p90: round(percentile(s, 90)),
  };
};

/** Latest-attempt wall minutes of a completed run (job-minute proxy for single-job workflows). */
export function runWallMinutes(run) {
  if (run.status !== 'completed') return 0;
  const d =
    (ms(run.updated_at) - ms(run.run_started_at ?? run.created_at)) / 60_000;
  return Number.isFinite(d) && d > 0 ? d : 0;
}

/** Job minutes of one sampled run. */
export function jobMinutes(jobs) {
  let total = 0;
  for (const job of jobs) {
    const d = (ms(job.completed_at) - ms(job.started_at)) / 60_000;
    if (Number.isFinite(d) && d > 0) total += d;
  }
  return total;
}

/**
 * Stratified estimate of total job-minutes: completed runs per conclusion
 * times the mean job-minutes of sampled runs with that conclusion. Null when
 * a populated stratum has no sample.
 */
export function stratifiedMinutes(runs, sampled) {
  const perRun = new Map(sampled.map(s => [s.run.id, jobMinutes(s.jobs)]));
  const strata = {};
  for (const run of runs) {
    if (run.status !== 'completed') continue;
    const row = (strata[run.conclusion] ??= {
      runs: 0,
      sampled: 0,
      minutes: 0,
    });
    row.runs++;
    if (perRun.has(run.id)) {
      row.sampled++;
      row.minutes += perRun.get(run.id);
    }
  }
  let total = 0;
  let exact = true;
  for (const row of Object.values(strata)) {
    if (!row.sampled) return { minutes: null, estimated: true, strata };
    total += (row.minutes / row.sampled) * row.runs;
    if (row.sampled < row.runs) exact = false;
  }
  return { minutes: total, estimated: !exact, strata };
}

/** Failed-check signatures and the connected-component lower bound. */
export function failureSignatures(failedGroups) {
  const counts = new Map();
  for (const checks of failedGroups) {
    const failed = [...new Set(checks)].sort();
    const specific = failed.filter(name => !AGGREGATOR.test(name));
    const key = JSON.stringify(specific.length ? specific : failed);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const keys = [...counts.keys()].map(k => JSON.parse(k));
  const parent = keys.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map();
  keys.forEach((names, i) => {
    for (const name of names) {
      if (owner.has(name)) parent[find(i)] = find(owner.get(name));
      else owner.set(name, i);
    }
  });
  return {
    upperBound: counts.size,
    lowerBound: new Set(keys.map((_, i) => find(i))).size,
    top: [...counts.entries()]
      .map(([k, groups]) => ({ checks: JSON.parse(k), groups }))
      .sort(
        (a, b) =>
          b.groups - a.groups || a.checks.join().localeCompare(b.checks.join())
      )
      .slice(0, 5),
  };
}

/**
 * Required-green time of a PR head: every required context's latest
 * completion passes, and the time is the latest of those completions.
 * @param {Record<string, Array<{conclusion: string, completedAt: string}>> | null} checks
 */
export function requiredGreenAt(checks, requiredContexts) {
  if (!checks || !requiredContexts?.length) return null;
  const byName = new Map();
  for (const [name, list] of Object.entries(checks))
    byName.set(lower(name), [...(byName.get(lower(name)) ?? []), ...list]);
  let latest = null;
  for (const name of requiredContexts) {
    const list = (byName.get(lower(name)) ?? []).filter(c =>
      Number.isFinite(ms(c.completedAt))
    );
    if (!list.length) return null;
    const last = list.reduce((a, b) =>
      ms(b.completedAt) > ms(a.completedAt) ? b : a
    );
    if (!PASSED.has(lower(last.conclusion))) return null;
    latest = Math.max(latest ?? 0, ms(last.completedAt));
  }
  return latest;
}

/** Union length of [start, end] intervals clipped to [from, to], and its intervals. */
export function intervalUnion(intervals, from, to) {
  const clipped = intervals
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const [a, b] of clipped) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return {
    ms: merged.reduce((sum, [a, b]) => sum + b - a, 0),
    intervals: merged,
  };
}

function requiredGates({ requiredContexts, workflows, ciRuns, sampled }) {
  const workflowNames = new Map();
  for (const run of workflows)
    if (run.name !== 'CI') workflowNames.set(lower(run.name), run.name);
  const jobNames = new Set(
    sampled.flatMap(s => s.jobs.map(j => lower(j.name)))
  );
  const failedCi = ciRuns.filter(r => FAILED.has(r.conclusion)).length;
  const byContext = {};
  const unobserved = [];
  let total = 0;
  let estimated = false;
  for (const context of requiredContexts) {
    const workflow = workflowNames.get(lower(context));
    if (workflow) {
      const runs = workflows.filter(
        r => r.name === workflow && r.status === 'completed'
      );
      const failed = runs.filter(r => FAILED.has(r.conclusion)).length;
      byContext[context] = { basis: 'workflow-run', runs: runs.length, failed };
      total += failed;
    } else if (jobNames.has(lower(context))) {
      // Cancelled groups fail their aggregates closed; only failed groups
      // count, estimated from the sampled failed groups.
      const failedSample = sampled.filter(s => FAILED.has(s.run.conclusion));
      const failed = failedSample.filter(s =>
        s.jobs.some(
          j => lower(j.name) === lower(context) && FAILED.has(j.conclusion)
        )
      ).length;
      const count = failedSample.length
        ? Math.round((failed / failedSample.length) * failedCi)
        : failedCi === 0
          ? 0
          : null;
      byContext[context] = {
        basis: 'ci-job-sample',
        sampledFailedRuns: failedSample.length,
        failedInSample: failed,
        failed: count,
      };
      if (failedSample.length < failedCi) estimated = true;
      total += count ?? 0;
    } else unobserved.push(context);
  }
  return { requiredContexts, total, estimated, byContext, unobserved };
}

/**
 * @param {{
 *   groupRuns?: any[], sampledGroupJobs?: any[], mergeGroupRuns?: any[] | null,
 *   requiredContexts?: string[] | null, removals?: any[] | null, mergedPrs?: any[],
 *   mergedCounts?: Record<string, number> | null, escapes?: any,
 *   firstAdmissionSeconds?: any, now: number | string, windowHours?: number,
 *   complete?: { groupRuns?: boolean, jobs?: boolean, mergeGroupRuns?: boolean,
 *     removals?: boolean, mergedPrs?: boolean },
 * }} input
 */
export function summarizeSplit({
  groupRuns = [],
  sampledGroupJobs = [],
  mergeGroupRuns = null,
  requiredContexts = null,
  removals = null,
  mergedPrs = [],
  mergedCounts = null,
  escapes = null,
  firstAdmissionSeconds = null,
  now,
  windowHours = 24,
  complete = {},
}) {
  const nowMs = typeof now === 'number' ? now : ms(now);
  const from = nowMs - windowHours * HOUR_MS;
  const inWindow = t => ms(t) > from && ms(t) <= nowMs;
  const ciRuns = groupRuns.filter(r => inWindow(r.created_at));
  const ciIds = new Set(ciRuns.map(r => r.id));
  const sampled = sampledGroupJobs.filter(
    s => ciIds.has(s.run.id) && s.run.status === 'completed'
  );
  const workflowsKnown =
    Array.isArray(mergeGroupRuns) && complete.mergeGroupRuns === true;
  // A truncated job sample still estimates per conclusion; it is flagged below.
  const ciKnown = complete.groupRuns === true;
  const workflows = workflowsKnown
    ? mergeGroupRuns.filter(r => inWindow(r.created_at))
    : [];
  const nonCi = workflows.filter(r => r.name !== 'CI');

  const byWorkflow = {};
  let failedWorkflows = 0;
  for (const run of workflows) {
    if (run.status !== 'completed') continue;
    const row = (byWorkflow[run.name] ??= { runs: 0, failed: 0, cancelled: 0 });
    row.runs++;
    if (FAILED.has(run.conclusion)) {
      row.failed++;
      failedWorkflows++;
    } else if (run.conclusion === 'cancelled') row.cancelled++;
  }

  const gates =
    workflowsKnown && ciKnown && requiredContexts?.length
      ? requiredGates({ requiredContexts, workflows, ciRuns, sampled })
      : null;

  const ciMinutes = ciKnown
    ? stratifiedMinutes(ciRuns, sampled)
    : { minutes: null, estimated: true };
  const cancelledCi = ciRuns.filter(r => r.conclusion === 'cancelled');
  const cancelledHeads = new Set(cancelledCi.map(r => r.head_sha));
  const cancelledCiMinutes = ciKnown
    ? stratifiedMinutes(cancelledCi, sampled)
    : { minutes: null, estimated: true };
  const nonCiMinutes = nonCi.reduce((sum, r) => sum + runWallMinutes(r), 0);
  const nonCiInvalidated = nonCi
    .filter(r => cancelledHeads.has(r.head_sha))
    .reduce((sum, r) => sum + runWallMinutes(r), 0);
  const minutesKnown = workflowsKnown && ciMinutes.minutes !== null;
  const runnerMinutes = minutesKnown ? ciMinutes.minutes + nonCiMinutes : null;
  const invalidatedMinutes =
    workflowsKnown && cancelledCiMinutes.minutes !== null
      ? cancelledCiMinutes.minutes + nonCiInvalidated
      : null;

  const failedByHead = new Map();
  for (const run of nonCi)
    if (FAILED.has(run.conclusion))
      failedByHead.set(run.head_sha, [
        ...(failedByHead.get(run.head_sha) ?? []),
        run.name,
      ]);
  const sampledById = new Map(sampled.map(s => [s.run.id, s]));
  const signatureGroups = [];
  let failedCiGroups = 0;
  let sampledFailedCiGroups = 0;
  let sampledFailedWithoutGate = 0;
  const gateNames = new Set((requiredContexts ?? []).map(lower));
  for (const run of ciRuns) {
    if (!FAILED.has(run.conclusion)) {
      const other = failedByHead.get(run.head_sha);
      if (other) signatureGroups.push(other);
      continue;
    }
    failedCiGroups++;
    const s = sampledById.get(run.id);
    if (!s) continue;
    sampledFailedCiGroups++;
    const failedJobs = s.jobs
      .filter(j => FAILED.has(j.conclusion))
      .map(j => j.name);
    const failed = [...failedJobs, ...(failedByHead.get(run.head_sha) ?? [])];
    if (!failed.some(name => gateNames.has(lower(name))))
      sampledFailedWithoutGate++;
    signatureGroups.push(failed.length ? failed : ['(no failed job)']);
  }

  const byReason = {};
  const ejections = [];
  let mergedRemovals = 0;
  for (const r of removals ?? []) {
    if (!inWindow(r.createdAt)) continue;
    const reason = lower(r.reason).trim().replace(/\s+/g, '_') || 'unknown';
    // GitHub also records a removal when an entry merges; that is not an ejection.
    if (reason === 'merged') {
      mergedRemovals++;
      continue;
    }
    ejections.push(r);
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  }
  const removalsKnown = Array.isArray(removals) && complete.removals === true;

  const mainMerged = new Map();
  for (const pr of mergedPrs)
    if (pr.baseRefName === 'main' && inWindow(pr.mergedAt))
      mainMerged.set(pr.number, pr);
  const finalSeconds = [];
  const greenToQueue = [];
  let greenUnknown = 0;
  let verifiedMerges = 0;
  for (const pr of mainMerged.values()) {
    const merged = ms(pr.mergedAt);
    const adds = (pr.enqueuedAt ?? [])
      .map(ms)
      .filter(t => Number.isFinite(t) && t <= merged)
      .sort((a, b) => a - b);
    if (pr.admissionCount >= 1 && adds.length) verifiedMerges++;
    if (!adds.length) continue;
    const lastAdd = adds.at(-1);
    finalSeconds.push((merged - lastAdd) / 1000);
    const green = requiredGreenAt(pr.headChecks, requiredContexts);
    if (green === null || green > lastAdd) greenUnknown++;
    else greenToQueue.push((lastAdd - green) / 1000);
  }

  const backlog = intervalUnion(
    ciRuns.map(g => [
      ms(g.run_started_at ?? g.created_at),
      (g.status === 'completed' ? ms(g.updated_at) : nowMs) +
        MERGE_TOLERANCE_MS,
    ]),
    from,
    nowMs
  );
  const backloggedMerges = [...mainMerged.values()].filter(pr =>
    backlog.intervals.some(
      ([a, b]) => ms(pr.mergedAt) >= a && ms(pr.mergedAt) <= b
    )
  ).length;
  const backlogHours = backlog.ms / HOUR_MS;

  const throughput = {};
  for (const [key, hours] of /** @type {Array<[string, number]>} */ ([
    ['6h', 6],
    ['24h', 24],
    ['7d', 168],
  ])) {
    const merges = mergedCounts?.[key];
    throughput[key] = Number.isSafeInteger(merges)
      ? { merges, perHour: round(merges / hours, 2) }
      : { merges: null, perHour: null };
  }

  const mergedComplete = complete.mergedPrs === true;
  const finalStat = stat(finalSeconds);
  const estimated = ciMinutes.estimated;
  return {
    schema: SPLIT_SCHEMA,
    window: {
      from: new Date(from).toISOString(),
      to: new Date(nowMs).toISOString(),
    },
    complete: {
      mergeGroupRuns: workflowsKnown,
      ciJobSample: ciKnown,
      requiredContexts: Boolean(requiredContexts?.length),
      removals: removalsKnown,
      mergedPrs: mergedComplete,
      mergedCounts: Boolean(mergedCounts),
    },
    sample: {
      ciRuns: ciRuns.filter(r => r.status === 'completed').length,
      sampledCiRuns: sampled.length,
      jobSampleTruncated: complete.jobs === false,
    },
    failedWorkflows: workflowsKnown
      ? { total: failedWorkflows, byWorkflow }
      : { total: null, byWorkflow: {} },
    failedRequiredGates: gates ?? {
      requiredContexts: requiredContexts ?? [],
      total: null,
      estimated: null,
      byContext: {},
      unobserved: [],
    },
    ejections: removalsKnown
      ? {
          total: ejections.length,
          prs: new Set(ejections.map(r => r.pr)).size,
          byReason,
          mergedRemovalsExcluded: mergedRemovals,
        }
      : { total: null, prs: null, byReason: {}, mergedRemovalsExcluded: null },
    invalidatedWork: {
      basis:
        'job-minutes on CI merge groups that were cancelled (stratified CI job sample) plus wall minutes of other merge-group workflow runs on the same heads',
      cancelledGroups: cancelledCi.length,
      jobMinutes: round(invalidatedMinutes),
      estimated: cancelledCiMinutes.estimated,
    },
    rootCauses:
      workflowsKnown && ciKnown
        ? {
            basis:
              'failed-check-set signatures (sampled failed CI jobs plus failed merge-group workflows on the same head); aggregators dropped when a specific check failed. upperBound counts distinct sets, lowerBound merges sets sharing a check. Not a log-level diagnosis.',
            failedCiGroups,
            sampledFailedCiGroups,
            sampledFailedGroupsWithoutGateFailure: sampledFailedWithoutGate,
            ...failureSignatures(signatureGroups),
          }
        : { failedCiGroups, upperBound: null, lowerBound: null, top: [] },
    timeToLand: {
      basis:
        'PRs merged to main in the window. fromFirstAdmission: first native ADD to mergedAt. fromFinalAdmission: last ADD before mergedAt to mergedAt.',
      fromFirstAdmissionSeconds: firstAdmissionSeconds,
      fromFinalAdmissionSeconds: mergedComplete
        ? finalStat
        : { n: finalStat.n, p50: null, p90: null },
    },
    greenToQueueSeconds: {
      basis:
        'latest completion of every ruleset-required context on the PR head to the last native ADD; unknown when a required context is missing, its latest run is not passing, or it completed after the ADD.',
      ...(mergedComplete && requiredContexts?.length
        ? stat(greenToQueue)
        : { n: greenToQueue.length, p50: null, p90: null }),
      unknown: greenUnknown,
    },
    throughput: {
      windows: throughput,
      backlogged: {
        basis:
          'merges to main while at least one CI merge-group run was in flight (2-minute merge tolerance), over that in-flight time',
        hours: round(backlogHours, 2),
        merges: mergedComplete ? backloggedMerges : null,
        perHour:
          mergedComplete && backlogHours > 0
            ? round(backloggedMerges / backlogHours, 2)
            : null,
      },
    },
    northStar: {
      basis:
        'PRs merged to main after native queue admission, per 1,000 merge-group runner-minutes: CI latest-attempt job-minutes (stratified by conclusion when sampled) plus wall minutes of the other merge-group workflows. PR CI minutes are excluded.',
      verifiedMerges: mergedComplete ? verifiedMerges : null,
      runnerMinutes: round(runnerMinutes),
      estimated,
      verifiedMergesPer1000RunnerMinutes:
        mergedComplete && runnerMinutes > 0
          ? round((verifiedMerges / runnerMinutes) * 1000, 2)
          : null,
      constraints: {
        timeToLandFinalP50Seconds: mergedComplete ? finalStat.p50 : null,
        escapedRegressions:
          escapes?.schema === 'jovie-review-escapes/v1'
            ? {
                windowDays: escapes.windowDays ?? null,
                escapedPrs: escapes.escapedPrs ?? null,
                escapeRate: escapes.escapeRate ?? null,
              }
            : null,
      },
    },
  };
}
