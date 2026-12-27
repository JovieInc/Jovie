// api-budget: github-app-graphql 60/hr - one roster page (50 PRs) per Green Enroll sweep, ordinarily 1-2 pages
// JOV-17667: "green but not queued" is the supply-side miss Green Enroll owns.
// After every roster sweep this reads every open PR into main, keeps the
// non-draft same-repo heads GitHub calls admissible (CLEAN, HAS_HOOKS,
// UNSTABLE) that are not in the native queue, and names why each one waits.
// A named hold is a rule that kept the head out on purpose (a merge-group
// failure at this exact head, a stop or lane-fix-red label, a person's
// dequeue, the re-enroll cap or its dwell). Anything else is unexplained: it
// raises an alert after GREEN_NOT_QUEUED_SLA_MS and is self-repaired with a
// per-PR Green Enroll dispatch. The ratchet is zero unexplained.
import { readFileSync } from 'node:fs';
import {
  countAutomaticQueueRemovals,
  DEQUEUE_RELEASE_LABELS,
} from './merge-queue-ejection-reenrollment.mjs';

export const GREEN_NOT_QUEUED_CONTEXT = 'jovie-green-not-queued/v1';
export const GREEN_NOT_QUEUED_SLA_MS = 5 * 60 * 1000;
export const ADMISSIBLE_STATES = Object.freeze([
  'CLEAN',
  'HAS_HOOKS',
  'UNSTABLE',
]);
export const MAX_REPAIRS_PER_SWEEP = 5;
const REENROLL_MAX_REMOVALS = 3;
const REENROLL_DWELL_MS = 5 * 60 * 1000;
const ROSTER_PAGE_SIZE = 50;
const ROSTER_PAGE_LIMIT = 6;
// Failure-policy reasons that mean the merge group failed at this exact head
// (scripts/merge-group-failure-hold.mjs). Each waits for a new head.
const REVISION_FAILURE_REASONS = new Set([
  'deterministic-source-failure',
  'revision-failed-at-head',
  'revision-retry-exhausted',
  'revision-retry-spent',
  'base-branch-failure',
  'admission-retry-spent',
  'admission-recovery-backoff',
]);

export const ROSTER_QUERY = `query GreenNotQueued($owner: String!, $repo: String!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, baseRefName: "main", first: ${ROSTER_PAGE_SIZE}, after: $after, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number isDraft isCrossRepository isInMergeQueue mergeStateStatus headRefOid
        labels(first: 50) { nodes { name } }
        commits(last: 1) { nodes { commit { committedDate } } }
        timelineItems(last: 20, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT]) {
          nodes { __typename ... on RemovedFromMergeQueueEvent { createdAt reason actor { __typename login } } }
        }
        ready: timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) {
          nodes { ... on ReadyForReviewEvent { createdAt } }
        }
      }
    }
  }
}`;

const isBot = actor =>
  actor?.__typename === 'Bot' || /\[bot\]$/i.test(String(actor?.login || ''));

/** Latest Green Enroll receipt per PR from this sweep. */
function latestReceipts(receipts) {
  const byPr = new Map();
  for (const row of Array.isArray(receipts) ? receipts : []) {
    if (Number.isSafeInteger(row?.pr)) byPr.set(row.pr, row);
  }
  return byPr;
}

/**
 * Name why one admissible, unqueued head waits, or return null when nothing
 * named holds it.
 */
export function holdReason({ pr, receipt, blocking, now }) {
  if (receipt?.decision === 'held') return `held:${receipt.reason}`;
  const blockers = pr.labels.filter(name => blocking.has(name.toLowerCase()));
  if (blockers.length > 0) return `blocking-label:${blockers.join(',')}`;
  const removal = pr.removals.at(-1);
  const removedAt = Date.parse(removal?.createdAt);
  const committedAt = Date.parse(pr.headCommittedAt);
  const unchangedSinceRemoval =
    Number.isFinite(removedAt) &&
    (!Number.isFinite(committedAt) || committedAt <= removedAt);
  if (!unchangedSinceRemoval) return null;
  const reason = String(removal.reason || 'unknown').toLowerCase();
  if (
    reason === 'manual' &&
    removal.actor?.__typename === 'User' &&
    !isBot(removal.actor)
  ) {
    return `human-dequeued:${removal.actor.login}`;
  }
  // A lane's own dequeue stays the lane's until it clears its label (#29537).
  const laneLabels = pr.labels.filter(name =>
    DEQUEUE_RELEASE_LABELS.includes(name.toLowerCase())
  );
  if (reason === 'manual' && isBot(removal.actor) && laneLabels.length > 0) {
    return `lane-dequeue:${laneLabels.join(',')}`;
  }
  const failureReason = /^head-unchanged-since-removal:[^:]*:(.+)$/.exec(
    receipt?.reason ?? ''
  )?.[1];
  if (failureReason && REVISION_FAILURE_REASONS.has(failureReason)) {
    return `merge-group-failed:${failureReason}`;
  }
  const removals = countAutomaticQueueRemovals(pr.removals, pr.headCommittedAt);
  if (removals >= REENROLL_MAX_REMOVALS)
    return `reenroll-cap-exhausted:${removals}x`;
  if (now - removedAt < REENROLL_DWELL_MS) return 'reenroll-dwell';
  // Any policy verdict on a group that failed at this head is that named rule,
  // including reasons added after this list (TIM-181 failure-deferred, #29592).
  if (failureReason && reason === 'failed_checks') {
    return `merge-group-failed:${failureReason}`;
  }
  return null;
}

const notGreenAt = receipt =>
  receipt?.decision === 'skip' &&
  /^(?:merge-state-not-admissible|head-moved):/.test(receipt.reason ?? '')
    ? receipt.at
    : undefined;

/** Why an unnamed wait is unexplained (for the receipt and the alert). */
function unexplainedReason(pr, receipt) {
  if (!receipt) return 'no-decision';
  if (receipt.decision === 'error') return `enqueue-error:${receipt.reason}`;
  if (receipt.decision === 'enqueued') return 'enqueued-but-absent';
  const removal = pr.removals.at(-1);
  if (receipt.reason?.startsWith('head-unchanged-since-removal:')) {
    return `unreleased-removal:${String(removal?.reason || 'unknown').toLowerCase()}`;
  }
  return `state-changed-after-read:${receipt.reason}`;
}

/** @returns {{ number:number, isDraft:boolean, isCrossRepository:boolean, isInMergeQueue:boolean, head:string, mergeState:string, labels:string[], headCommittedAt?:string, readyAt?:string, removals:any[] }} */
export function normalizeRosterNode(node) {
  return {
    number: node.number,
    isDraft: node.isDraft === true,
    isCrossRepository: node.isCrossRepository === true,
    isInMergeQueue: node.isInMergeQueue === true,
    mergeState: String(node.mergeStateStatus || 'UNKNOWN'),
    head: String(node.headRefOid || ''),
    labels: (node.labels?.nodes ?? []).map(label => String(label?.name || '')),
    headCommittedAt: node.commits?.nodes?.[0]?.commit?.committedDate,
    readyAt: node.ready?.nodes?.[0]?.createdAt,
    removals: (node.timelineItems?.nodes ?? []).filter(
      item => item?.__typename === 'RemovedFromMergeQueueEvent'
    ),
  };
}

/**
 * The metric: every green, unqueued, same-repo PR with its hold reason and age.
 * @param {{ roster: any[], receipts?: any[], queued?: Set<number>, blocking: Set<string>, now: number, slaMs?: number }} input
 */
export function measureGreenNotQueued({
  roster,
  receipts = [],
  queued = new Set(),
  blocking,
  now,
  slaMs = GREEN_NOT_QUEUED_SLA_MS,
}) {
  const byPr = latestReceipts(receipts);
  const rows = [];
  for (const pr of roster) {
    if (
      pr.isDraft ||
      pr.isCrossRepository ||
      pr.isInMergeQueue ||
      queued.has(pr.number)
    )
      continue;
    if (!ADMISSIBLE_STATES.includes(pr.mergeState)) continue;
    const receipt = byPr.get(pr.number);
    const named = holdReason({ pr, receipt, blocking, now });
    const since = Math.max(
      // A head this sweep read as not yet green turned green after that read (#29585).
      ...[
        pr.headCommittedAt,
        pr.removals.at(-1)?.createdAt,
        // A draft is never admissible, so a wait starts no earlier than ready (#30001).
        pr.readyAt,
        notGreenAt(receipt),
      ]
        .map(value => Date.parse(value))
        .filter(Number.isFinite),
      Number.NEGATIVE_INFINITY
    );
    const ageS = Number.isFinite(since)
      ? Math.max(0, Math.round((now - since) / 1000))
      : null;
    rows.push({
      pr: pr.number,
      head: pr.head.slice(0, 12),
      named: named !== null,
      reason: named ?? unexplainedReason(pr, receipt),
      ageS,
      pastSla: named === null && (ageS === null || ageS * 1000 > slaMs),
    });
  }
  rows.sort(
    (a, b) => (b.ageS ?? Infinity) - (a.ageS ?? Infinity) || a.pr - b.pr
  );
  const unexplained = rows.filter(row => !row.named);
  return {
    count: rows.length,
    named: rows.length - unexplained.length,
    unexplained: unexplained.length,
    unexplainedPastSla: unexplained.filter(row => row.pastSla).length,
    oldestAgeS: rows.reduce((max, row) => Math.max(max, row.ageS ?? 0), 0),
    oldestUnexplainedAgeS: unexplained.reduce(
      (max, row) => Math.max(max, row.ageS ?? 0),
      0
    ),
    rows,
  };
}

const minutes = seconds => `${Math.round((seconds ?? 0) / 60)}m`;

/** Commit status description: at most 140 characters. */
export function describeMetric(metric) {
  const text =
    `green-not-queued=${metric.count} unexplained=${metric.unexplained} ` +
    `(past 5m: ${metric.unexplainedPastSla}) named=${metric.named} oldest=${minutes(metric.oldestAgeS)}`;
  return text.slice(0, 140);
}

/** PRs to self-repair: unexplained past the SLA, oldest first, bounded. */
export function repairTargets(metric, limit = MAX_REPAIRS_PER_SWEEP) {
  return metric.rows
    .filter(row => !row.named && row.pastSla)
    .slice(0, limit)
    .map(row => row.pr);
}

export async function readRoster(graphql, { owner, repo }) {
  const roster = [];
  const cursors = new Set();
  let after = null;
  for (let page = 0; page < ROSTER_PAGE_LIMIT; page += 1) {
    const data = await graphql(ROSTER_QUERY, { owner, repo, after });
    const connection = data?.repository?.pullRequests;
    if (!Array.isArray(connection?.nodes) || !connection.pageInfo) {
      throw new Error('open PR roster unavailable');
    }
    roster.push(...connection.nodes.map(normalizeRosterNode));
    if (!connection.pageInfo.hasNextPage) return roster;
    after = connection.pageInfo.endCursor;
    if (!after || cursors.has(after))
      throw new Error('open PR roster cursor did not advance');
    cursors.add(after);
  }
  throw new Error(`open PR roster exceeded ${ROSTER_PAGE_LIMIT} pages`);
}

export async function readQueued(graphql, { owner, repo }) {
  const queued = new Set();
  let after = null;
  for (let page = 0; page < 10; page += 1) {
    const data = await graphql(
      `query($owner:String!,$repo:String!,$after:String){repository(owner:$owner,name:$repo){mergeQueue(branch:"main"){entries(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{pullRequest{number}}}}}}`,
      { owner, repo, after }
    );
    const entries = data?.repository?.mergeQueue?.entries;
    if (!Array.isArray(entries?.nodes))
      throw new Error('merge queue unavailable');
    for (const node of entries.nodes) queued.add(node.pullRequest.number);
    if (!entries.pageInfo?.hasNextPage) return queued;
    after = entries.pageInfo.endCursor;
    if (!after) throw new Error('merge queue cursor did not advance');
  }
  throw new Error('merge queue exceeded 10 pages');
}

/**
 * One measurement after a Green Enroll roster sweep: read, classify, publish
 * the status on main, alert, and dispatch the bounded self-repair.
 * @param {{ graphql: Function, rest: Function, dispatch: Function, owner: string, repo: string, mainSha: string, runUrl: string, receipts: any[], blocking: Set<string>, now: number, log: Function, dryRun?: boolean }} io
 */
export async function runGreenNotQueued(io) {
  const [roster, queued] = await Promise.all([
    readRoster(io.graphql, io),
    readQueued(io.graphql, io),
  ]);
  const metric = measureGreenNotQueued({
    roster,
    receipts: io.receipts,
    queued,
    blocking: io.blocking,
    now: io.now,
  });
  const description = describeMetric(metric);
  io.log(
    `green-not-queued ${JSON.stringify({ ...metric, observedAt: new Date(io.now).toISOString() })}`
  );
  for (const row of metric.rows) {
    io.log(
      `  #${row.pr}@${row.head} ${row.named ? 'named' : 'UNEXPLAINED'} ${row.reason} age=${minutes(row.ageS)}`
    );
  }
  if (/^[0-9a-f]{40}$/.test(io.mainSha ?? '')) {
    await io.rest(
      'POST',
      `repos/${io.owner}/${io.repo}/statuses/${io.mainSha}`,
      {
        state: 'success',
        context: GREEN_NOT_QUEUED_CONTEXT,
        description,
        target_url: io.runUrl,
      }
    );
  }
  const repairs = repairTargets(metric);
  if (metric.unexplainedPastSla > 0) {
    io.log(
      `::warning title=Green PR not queued without a named hold::${metric.rows
        .filter(row => !row.named && row.pastSla)
        .map(row => `#${row.pr} ${row.reason} ${minutes(row.ageS)}`)
        .join('; ')}`
    );
  }
  const repaired = [];
  for (const number of repairs) {
    if (io.dryRun) continue;
    try {
      await io.dispatch(number);
      repaired.push(number);
    } catch (error) {
      io.log(
        `::warning title=Green-not-queued repair dispatch failed::#${number} ${String(error.message).split('\n')[0]}`
      );
    }
  }
  if (repaired.length > 0)
    io.log(
      `green-not-queued repair dispatched: ${repaired.map(n => `#${n}`).join(' ')}`
    );
  return { metric, description, repaired };
}

export function readReceipts(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
