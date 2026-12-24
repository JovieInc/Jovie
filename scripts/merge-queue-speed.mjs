#!/usr/bin/env node
// Merge-queue speed baseline (24h by default): PR CI and merge-group CI
// p50/p95, group success (2h/6h/24h), critical-path jobs, enqueue-to-merge
// wait, merges/hour and merge-group runner-minutes per merge.
// Writes docs/metrics/merge-queue-speed-latest.json; shipping-slo embeds its
// digest block in the lanes status gist that Summer reads.
// api-budget: github-app-core 260/hr - daily run lists, job reads and <=10 Activity reads within 220, then 1 ruleset read and <=40 sliced merge_group run pages
// api-budget: github-app-graphql 55/hr - once a day: <=5 merged-PR pages, <=40 merged-head required-check batches, <=5 removal pages, 1 window count
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBiomeJson } from './lib/format-biome-json.mjs';
import { summarize } from './lib/merge-queue-speed.mjs';
import { summarizeSplit } from './lib/merge-queue-split.mjs';
import { collectSplitInputs } from './lib/merge-queue-split-collect.mjs';

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag);
  return i === -1 ? fallback : process.argv[i + 1];
};
const API_CLIENT_CLI = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/api-client/cli.ts'
);
const gh = args =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [API_CLIENT_CLI, 'gh', '--priority', 'report', '--', 'api', ...args],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        ...(args[0].includes('/activity?') && {
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      }
    )
  );

const SHA = /^[a-f0-9]{40}$/;
const CORE_READ_LIMIT = 220;
const MAX_ACTIVITY_READS = 10;
function matchSourcePush(rows, pr, prRuns) {
  const ref = `refs/heads/${pr.headRefName}`;
  if (
    !Array.isArray(rows) ||
    rows.length >= 100 ||
    rows.some(
      row =>
        row?.ref !== ref ||
        !Number.isSafeInteger(row.id) ||
        row.id <= 0 ||
        !SHA.test(row.before) ||
        !SHA.test(row.after) ||
        !Number.isFinite(Date.parse(row.timestamp))
    ) ||
    new Set(rows.map(row => row.id)).size !== rows.length
  )
    return null;
  const merged = Date.parse(pr.mergedAt);
  const opened = Date.parse(pr.createdAt);
  const prior = rows.filter(row => {
    const at = Date.parse(row.timestamp);
    return at > opened && at <= merged;
  });
  const matches = prior.filter(row => row.after === pr.headRefOid);
  if (matches.length !== 1) return null;
  const [push] = matches;
  const pushed = Date.parse(push.timestamp);
  if (
    push.activity_type !== 'push' ||
    push.before === push.after ||
    /^0+$/.test(push.before) ||
    pushed >= merged ||
    prior.some(row => row.id !== push.id && Date.parse(row.timestamp) >= pushed)
  )
    return null;
  const run = prRuns.find(run => {
    const created = Date.parse(run.created_at);
    return (
      Number.isSafeInteger(run.id) &&
      run.id > 0 &&
      run.head_sha === push.after &&
      run.head_branch === pr.headRefName &&
      run.repository?.id === pr.repository.databaseId &&
      run.head_repository?.id === pr.headRepository.databaseId &&
      created >= pushed &&
      created < merged
    );
  });
  return run
    ? {
        pr: pr.number,
        activityId: push.id,
        before: push.before,
        sourceSha: push.after,
        pushedAt: push.timestamp,
        sourceValidationRunId: run.id,
        firstAllRequiredGreenAt: null,
      }
    : null;
}

function collectSourcePushEvidence({
  gh,
  repo,
  mergedPrs,
  prRuns,
  limit,
  complete,
}) {
  const sameRepository = pr =>
    Number.isSafeInteger(pr.repository?.databaseId) &&
    pr.repository.databaseId > 0 &&
    pr.repository.databaseId === pr.headRepository?.databaseId;
  const excluded = mergedPrs.filter(
    pr =>
      Number.isSafeInteger(pr.repository?.databaseId) &&
      Number.isSafeInteger(pr.headRepository?.databaseId) &&
      !sameRepository(pr)
  ).length;
  const candidates = mergedPrs
    .filter(
      pr =>
        sameRepository(pr) &&
        Number.isSafeInteger(pr.number) &&
        pr.number > 0 &&
        typeof pr.headRefName === 'string' &&
        pr.headRefName.length > 0 &&
        SHA.test(pr.headRefOid) &&
        Number.isFinite(Date.parse(pr.createdAt))
    )
    .sort(
      (a, b) => b.mergedAt.localeCompare(a.mergedAt) || b.number - a.number
    );
  let sampled = 0;
  const receipts = [];
  if (complete) {
    for (const pr of candidates.slice(0, limit)) {
      sampled++;
      const query = new URLSearchParams({
        ref: `refs/heads/${pr.headRefName}`,
        time_period: 'day',
        per_page: '100',
      });
      let rows;
      try {
        rows = gh([
          `repos/${repo}/activity?${query}`,
          '--jq',
          'map({id,activity_type,ref,before,after,timestamp})',
        ]);
      } catch {
        break;
      }
      const receipt = matchSourcePush(rows, pr, prRuns);
      if (receipt) receipts.push(receipt);
    }
  }
  const sharedIds = new Set(
    receipts
      .map(row => row.activityId)
      .filter((id, i, ids) => ids.indexOf(id) !== i)
  );
  const matched = receipts.filter(row => !sharedIds.has(row.activityId));
  return {
    basis: 'github-repository-activity',
    completeInventory: complete,
    sampled,
    matched: matched.length,
    excludedCrossRepo: excluded,
    unknown: complete ? mergedPrs.length - excluded - matched.length : null,
    receipts: matched,
  };
}

export function collect({
  gh,
  repo,
  now = Date.now(),
  hours = 24,
  maxJobs = 200,
  collectionId = null,
  escapes = null,
  split: splitEnabled = false,
}) {
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24)
    throw new Error('--hours must be > 0 and <= 24');
  if (!Number.isInteger(maxJobs) || maxJobs < 1 || maxJobs > 200)
    throw new Error('--max-jobs must be an integer from 1 to 200');
  const completeness = {};
  let coreReads = 0;
  const coreGh = args => {
    coreReads++;
    return gh(args);
  };
  // Always cover the advertised 24h/6h/2h windows; caps remain unchanged.
  const collectionHours = Math.max(hours, 24);
  const since = new Date(now - collectionHours * 3_600_000).toISOString();

  function listRuns(workflow, event) {
    const runs = new Map();
    let rawCount = 0;
    let totalCount;
    let consistent = true;
    for (let page = 1; page <= 10; page++) {
      const body = coreGh([
        `repos/${repo}/actions/workflows/${workflow}/runs?event=${event}&created=>=${since}&per_page=100&page=${page}`,
      ]);
      if (page === 1) totalCount = body.total_count;
      else if (body.total_count !== totalCount) consistent = false;
      rawCount += body.workflow_runs.length;
      for (const run of body.workflow_runs) {
        const previous = runs.get(run.id);
        if (previous) consistent = false;
        const attempt = run.run_attempt ?? 1;
        const priorAttempt = previous?.run_attempt ?? 1;
        if (
          !previous ||
          attempt > priorAttempt ||
          (attempt === priorAttempt &&
            Date.parse(run.updated_at) > Date.parse(previous.updated_at))
        )
          runs.set(run.id, run);
      }
      if (body.workflow_runs.length < 100) break;
    }
    completeness[event] =
      consistent &&
      rawCount < 1000 &&
      (totalCount === undefined || totalCount === runs.size);
    return [...runs.values()];
  }

  const groupRuns = listRuns('ci.yml', 'merge_group');
  const prRuns = listRuns('source-validation.yml', 'pull_request');

  // Uniform sample of completed merge-group runs for job-level timing.
  const completed = groupRuns.filter(r => r.status === 'completed');
  const step = Math.max(1, Math.ceil(completed.length / maxJobs));
  const sampledGroupJobs = [];
  let jobSampleError;
  for (let i = 0; i < completed.length; i += step) {
    const run = completed[i];
    let page;
    try {
      const attempt =
        Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0
          ? `/attempts/${run.run_attempt}`
          : '';
      page = coreGh([
        `repos/${repo}/actions/runs/${run.id}${attempt}/jobs?per_page=100`,
      ]);
    } catch {
      jobSampleError = 'request-failed';
      break;
    }
    if (!Array.isArray(page?.jobs)) {
      jobSampleError = 'incomplete-response';
      break;
    }
    sampledGroupJobs.push({
      run,
      jobs: page.jobs,
      complete:
        Number.isInteger(page.total_count) &&
        page.total_count === page.jobs.length,
    });
  }

  // The earliest ADD is independent of the bounded suffix, even for a PR
  // that entered the queue more than ten times or before the report window.
  const query = `query($q:String!,$after:String) {
    search(query:$q,type:ISSUE,first:100,after:$after) {
      issueCount pageInfo { hasNextPage endCursor }
      nodes { ... on PullRequest {
        number baseRefName createdAt mergedAt headRefName headRefOid
        repository { databaseId }
        headRepository { databaseId }
        firstAdmission: timelineItems(itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT],first:1) {
          nodes { ... on AddedToMergeQueueEvent { createdAt } }
        }
        timelineItems(itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT],last:10) {
          totalCount nodes { ... on AddedToMergeQueueEvent { createdAt } }
        }
      } }
    }
  }`;
  const mergedPrs = [];
  let after = null;
  let mergedComplete = false;
  let distinctMergedPrCount;
  for (let page = 0; page < 5; page++) {
    const args = [
      'graphql',
      '-f',
      `query=${query}`,
      '-f',
      `q=repo:${repo} is:pr is:merged merged:${since}..${new Date(now).toISOString()}`,
    ];
    if (after) args.push('-f', `after=${after}`);
    // A partial GraphQL response (including a gh non-zero exit) cannot
    // certify this cohort. Keep independently collected Actions telemetry.
    let response;
    try {
      response = gh(args);
    } catch {
      completeness.mergedPrSearchError = 'request-failed';
      break;
    }
    const body = response?.data?.search;
    if (
      response?.errors?.length ||
      !Array.isArray(body?.nodes) ||
      body.nodes.some(
        pr =>
          !Number.isFinite(Date.parse(pr?.mergedAt)) ||
          !Array.isArray(pr.timelineItems?.nodes) ||
          pr.timelineItems.nodes.some(
            n => !Number.isFinite(Date.parse(n?.createdAt))
          )
      ) ||
      typeof body.pageInfo?.hasNextPage !== 'boolean'
    ) {
      completeness.mergedPrSearchError = 'incomplete-response';
      break;
    }
    const total = body.issueCount;
    if (page === 0)
      distinctMergedPrCount =
        Number.isSafeInteger(total) && total >= 0 ? total : null;
    else if (total !== distinctMergedPrCount) distinctMergedPrCount = null;
    for (const pr of body.nodes) {
      mergedPrs.push({
        number: pr.number,
        baseRefName: pr.baseRefName,
        createdAt: pr.createdAt,
        mergedAt: pr.mergedAt,
        headRefName: pr.headRefName,
        headRefOid: pr.headRefOid,
        repository: pr.repository,
        headRepository: pr.headRepository,
        firstAdmission: pr.firstAdmission,
        admissionCount: pr.timelineItems.totalCount,
        enqueuedAt: pr.timelineItems.nodes.map(n => n.createdAt),
        queueEventsComplete:
          Number.isInteger(pr.timelineItems.totalCount) &&
          pr.timelineItems.totalCount <= pr.timelineItems.nodes.length,
      });
    }
    if (!body.pageInfo.hasNextPage) {
      mergedComplete = true;
      break;
    }
    after = body.pageInfo.endCursor;
  }

  const summary = summarize({
    prRuns,
    groupRuns,
    sampledGroupJobs,
    mergedPrs,
    distinctMergedPrCount,
    now,
    windowHours: hours,
    collection: {
      status: 'collected',
      collectionId,
      prRunsComplete: completeness.pull_request,
      groupRunsComplete: completeness.merge_group,
      mergedPrsComplete: mergedComplete,
      ...(completeness.mergedPrSearchError && {
        mergedPrSearchError: completeness.mergedPrSearchError,
      }),
      jobsComplete: !jobSampleError && sampledGroupJobs.every(s => s.complete),
      ...(jobSampleError && { jobSampleError }),
      queueEventsComplete: mergedPrs.every(p => p.queueEventsComplete),
    },
  });
  summary.repo = repo;
  summary.sourcePushEvidence = collectSourcePushEvidence({
    gh: coreGh,
    repo,
    mergedPrs: mergedPrs.filter(
      pr =>
        pr.baseRefName === 'main' &&
        Date.parse(pr.mergedAt) > now - hours * 3_600_000
    ),
    prRuns,
    limit: Math.min(MAX_ACTIVITY_READS, CORE_READ_LIMIT - coreReads),
    complete: summary.mainMergeThroughput.complete,
  });
  if (splitEnabled) {
    const windowStart = now - hours * 3_600_000;
    const { headChecks, mergeGroupRunsComplete, ...split } = collectSplitInputs(
      {
        gh,
        coreGh,
        repo,
        mergedPrs: mergedPrs.filter(
          pr => Date.parse(pr.mergedAt) > windowStart
        ),
        now,
        hours,
        since,
      }
    );
    summary.split = summarizeSplit({
      ...split,
      groupRuns,
      sampledGroupJobs,
      mergedPrs: mergedPrs.map(pr => ({
        ...pr,
        headChecks: headChecks.get(pr.headRefOid) ?? null,
      })),
      escapes,
      firstAdmissionSeconds:
        summary.mainFirstAdmission.firstEntryToMergeSeconds,
      now,
      windowHours: hours,
      complete: {
        groupRuns: completeness.merge_group,
        jobs: summary.collection.jobsComplete,
        mergeGroupRuns: mergeGroupRunsComplete,
        removals: split.removals !== null,
        mergedPrs: summary.mainMergeThroughput.complete,
      },
    });
  }
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hours = Number(arg('--hours', '24'));
  const escapesPath = arg(
    '--escapes',
    'docs/metrics/review-escapes-latest.json'
  );
  let escapes = null;
  try {
    if (existsSync(escapesPath))
      escapes = JSON.parse(readFileSync(escapesPath, 'utf8'));
  } catch {}
  const summary = collect({
    escapes,
    split: true,
    gh,
    repo: process.env.GITHUB_REPOSITORY || 'JovieInc/Jovie',
    hours,
    maxJobs: Number(arg('--max-jobs', '200')),
    collectionId: process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT || '1'}`
      : null,
  });
  const out = arg('--out', 'docs/metrics/merge-queue-speed-latest.json');
  writeFileSync(out, formatBiomeJson(summary));
  const m = s => (s === null ? 'n/a' : `${(s / 60).toFixed(1)}m`);
  const through = summary.mainMergeThroughput;
  const split = summary.split;
  if (through.signal === 'missing-data')
    console.warn(
      '::warning title=Main merge throughput unavailable::Merged PR inventory did not reconcile; no throughput verdict.'
    );
  else if (through.signal === 'below-floor')
    console.warn(
      `::warning title=Main merge throughput below floor::${through.merged1h} merges in the trailing hour; target ${through.floorPerHour}.`
    );
  if (summary.collection.jobSampleError)
    console.warn(
      '::warning title=Merge-group job sample unavailable::Published independent receipts; critical path and runner minutes unavailable.'
    );
  process.stdout.write(
    [
      `## Merge-queue speed (${hours}h)`,
      `- merges/h ${summary.mergesPerHour} (${summary.merges})`,
      `- main merges: ${through.merged1h ?? 'unknown'} in 1h, ${through.merged24h ?? 'unknown'} in 24h; ${through.signal}`,
      `- group success ${summary.groupSuccessRate} (2h ${summary.batchSizeGate.success2h})`,
      `- merge-group CI p50 ${m(summary.mergeGroupCiSeconds.p50)} p90 ${m(summary.mergeGroupCiSeconds.p90)} p95 ${m(summary.mergeGroupCiSeconds.p95)}`,
      `- PR CI p50 ${m(summary.prCiSeconds.p50)} p95 ${m(summary.prCiSeconds.p95)}`,
      `- queue wait p50 ${m(summary.queueWaitSeconds.p50)} p95 ${m(summary.queueWaitSeconds.p95)}`,
      `- first native entry to main merge p50 ${m(summary.mainFirstAdmission.firstEntryToMergeSeconds.p50)} p95 ${m(summary.mainFirstAdmission.firstEntryToMergeSeconds.p95)} (n=${summary.mainFirstAdmission.firstEntryToMergeSeconds.n}, merged PRs only)`,
      `- runner-min/merge ${summary.mergeGroupRunnerMinutesPerMerge}`,
      `- verified merges per 1,000 merge-group runner-min ${split.northStar.verifiedMergesPer1000RunnerMinutes ?? 'n/a'} (${split.northStar.verifiedMerges ?? 'n/a'} merges / ${split.northStar.runnerMinutes ?? 'n/a'} min)`,
      `- failed workflows ${split.failedWorkflows.total ?? 'n/a'}; failed required gates ${split.failedRequiredGates.total ?? 'n/a'}; ejections ${split.ejections.total ?? 'n/a'}`,
      `- invalidated speculative work ${split.invalidatedWork.jobMinutes ?? 'n/a'} job-min (${split.invalidatedWork.cancelledGroups} cancelled groups); failure signatures ${split.rootCauses.lowerBound ?? 'n/a'}-${split.rootCauses.upperBound ?? 'n/a'}`,
      `- time to land from final admission p50 ${m(split.timeToLand.fromFinalAdmissionSeconds.p50)}; green to queue p50 ${m(split.greenToQueueSeconds.p50)}`,
      `- merges/h 6h ${split.throughput.windows['6h'].perHour ?? 'n/a'}, 24h ${split.throughput.windows['24h'].perHour ?? 'n/a'}, 7d ${split.throughput.windows['7d'].perHour ?? 'n/a'}, backlogged ${split.throughput.backlogged.perHour ?? 'n/a'}`,
      ...summary.criticalPath.map(
        j => `- ${j.name}: p50 ${m(j.p50)} last ${j.lastShare}`
      ),
      '',
    ].join('\n')
  );
}
