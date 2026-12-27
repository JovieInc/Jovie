/**
 * Per-lane admission that scales by itself (JOV-17672). Replaces the flat
 * open-PR count (JOV-17524) for every non-exempt publication and adds queue
 * isolation to Merge Queue Green Enroll.
 *
 * Every number comes from the lane's own last 24 hours, read from GitHub's own
 * merge-queue attribution: a `RemovedFromMergeQueueEvent` with reason
 * `merged` is a pass for that PR's lane, and `failed_checks`,
 * `checks_timed_out` or `branch_protection_failure` is a failure of that PR.
 * PRs rebuilt behind a failure are never removed, so a casualty never counts
 * against its own lane.
 *
 *   budget = max(1, round((landed + open + 1) * passRate / PASS_RATE_TARGET) - repairBacklog)
 *
 * landed is the lane's merges in the window and open its non-draft PRs now,
 * so a lane at or above the pass-rate target always has room for one more and
 * widens as it lands (a quiet lane that suddenly has fifty green CSS PRs is
 * not held for having landed none yesterday). passRate is smoothed toward the
 * target so a lane with no outcomes starts healthy. Below the target the
 * product drops under the lane's own open count and the lane narrows. Every
 * PR waiting on repair takes a slot. The lane's commit-to-queue wait is
 * reported, not budgeted: its only baseline is other lanes' waits, and a
 * budget that read them would let one lane narrow another.
 *
 * Queue isolation: GitHub has one queue per branch, so a churning lane (its
 * last CHURN_STREAK outcomes failed) keeps at most one probe in the queue, and
 * a repeat offender (REPEAT_OFFENDER_FAILURES own failures in the window on
 * an unchanged head) goes to its repair lane instead of back into the queue.
 */
import { classifyPrLane } from './pr-lanes.mjs';

export const LANE_WINDOW_MS = 24 * 3_600_000;
export function lanePriority(pr) {
  const labels = (pr.labels?.nodes ?? pr.labels ?? []).map(l => l.name ?? l);
  const priority = [
    'prod-blocking',
    'golden-path',
    'production-promotion',
    'security-fast-track',
    'compounding',
    'merge-queue',
    'lane-admission',
  ].find(label => labels.includes(label));
  if (priority) return priority;
  const subject = `${pr.title ?? ''}\n${pr.headRefName ?? pr.branch ?? ''}`;
  if (
    /\b(?:golden[- ]path|production[- ]promotion)\b/i.test(subject) ||
    /^fix(?:\([^)]+\))?:.*\b(?:merge[- ]queue|lane[- ]admission|open[- ]pr[- ]cap)\b/i.test(
      pr.title ?? ''
    )
  )
    return 'shipping-control';
  return null;
}
/** The issue's bar for merge-group pass rate (JOV-17672). */
export const PASS_RATE_TARGET = 0.8;
/** Smoothing prior: a lane with no outcomes reads as PASS_RATE_TARGET. */
export const PRIOR_PASS = 4;
export const PRIOR_FAIL = 1;
export const CHURN_STREAK = 2;
export const REPEAT_OFFENDER_FAILURES = 2;
export const OWN_FAILURE_REASONS = Object.freeze([
  'failed_checks',
  'checks_timed_out',
  'branch_protection_failure',
]);
export const REPAIR_LABELS = Object.freeze([
  'lane-fix-red',
  'lane-fix-exhausted',
  'queue-poison',
]);

const EVENT_TYPES = Object.freeze({
  AddedToMergeQueueEvent: 'added',
  RemovedFromMergeQueueEvent: 'removed',
  ReadyForReviewEvent: 'ready',
  ConvertToDraftEvent: 'draft',
});

const lower = value => String(value ?? '').toLowerCase();
const time = value => {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : null;
};

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One GraphQL PullRequest node (number, isDraft, state, isInMergeQueue,
 * changedFiles, mergedAt, labels, files, commits(last:1), queue timeline) to
 * the shape admission reads.
 */
export function normalizePr(node, observedAt = Date.now()) {
  const files = (node?.files?.nodes ?? []).map(file => file.path);
  const { lane } = classifyPrLane(files, { changedFiles: node?.changedFiles });
  const events = (node?.timelineItems?.nodes ?? [])
    .map(item => ({
      type: EVENT_TYPES[item.__typename] ?? null,
      at: time(item.createdAt),
      reason: lower(item.reason),
    }))
    .filter(event => event.type && event.at !== null)
    .sort((a, b) => a.at - b.at);
  return {
    number: node.number,
    lane,
    observedAt,
    createdAt: time(node.createdAt),
    closedAt: time(node.closedAt ?? node.mergedAt),
    open: lower(node.state ?? 'open') === 'open',
    isDraft: node.isDraft === true,
    isInMergeQueue: node.isInMergeQueue === true,
    mergedAt: time(node.mergedAt),
    labels: (node?.labels?.nodes ?? node?.labels ?? []).map(label =>
      lower(typeof label === 'string' ? label : label?.name)
    ),
    lastCommitAt: time(node?.commits?.nodes?.[0]?.commit?.committedDate),
    events,
  };
}

/** Own merge-group outcomes, oldest first: { at, pass, number }. */
export function ownOutcomes(pr, { from = -Infinity, to = Infinity } = {}) {
  const out = [];
  for (const event of pr.events)
    if (event.type === 'removed' && event.at >= from && event.at <= to) {
      if (event.reason === 'merged')
        out.push({ at: event.at, pass: true, number: pr.number });
      else if (OWN_FAILURE_REASONS.includes(event.reason))
        out.push({ at: event.at, pass: false, number: pr.number });
    }
  return out;
}

/** Open at \`at\`: created, and not yet closed or merged. */
export function isOpenAt(pr, at) {
  if (at >= pr.observedAt) return pr.open;
  if (pr.createdAt !== null && pr.createdAt > at) return false;
  return pr.closedAt === null || pr.closedAt > at;
}

/** Draft at \`at\`: current state when observed, else replayed from ready/draft events. */
export function isDraftAt(pr, at) {
  if (at >= pr.observedAt) return pr.isDraft;
  const toggles = pr.events.filter(
    e => e.type === 'ready' || e.type === 'draft'
  );
  const last = toggles.filter(e => e.at <= at).at(-1);
  if (last) return last.type === 'draft';
  return toggles[0]?.type === 'ready';
}

/** In the merge queue at \`at\`: current state when observed, else its last queue event. */
export function inQueueAt(pr, at) {
  if (at >= pr.observedAt) return pr.open && pr.isInMergeQueue;
  const last = pr.events
    .filter(e => (e.type === 'added' || e.type === 'removed') && e.at <= at)
    .at(-1);
  return last?.type === 'added';
}

function stateAt(pr, at) {
  const removedBefore = pr.events.filter(
    e => e.type === 'removed' && e.at <= at
  );
  const addedBefore = pr.events.filter(e => e.type === 'added' && e.at <= at);
  const lastRemoval = removedBefore.at(-1) ?? null;
  const lastAdd = addedBefore.at(-1) ?? null;
  return { lastRemoval, lastAdd };
}

/** Waiting on repair: a repair label, or ejected for its own failure with no new head since. */
export function inRepair(pr, at = pr.observedAt) {
  if (!isOpenAt(pr, at)) return false;
  if (at >= pr.observedAt && pr.labels.some(l => REPAIR_LABELS.includes(l)))
    return true;
  const { lastRemoval, lastAdd } = stateAt(pr, at);
  if (!lastRemoval || !OWN_FAILURE_REASONS.includes(lastRemoval.reason))
    return false;
  if (lastAdd && lastAdd.at > lastRemoval.at) return false;
  return !(
    pr.lastCommitAt !== null &&
    pr.lastCommitAt > lastRemoval.at &&
    pr.lastCommitAt <= at
  );
}

/** Minutes from the head commit to its latest queue entry, when both fall in the window. */
function readyToQueueMinutes(pr, from, to) {
  const add = pr.events
    .filter(e => e.type === 'added' && e.at >= from && e.at <= to)
    .at(-1);
  if (!add || pr.lastCommitAt === null || pr.lastCommitAt > add.at) return null;
  return (add.at - pr.lastCommitAt) / 60_000;
}

/**
 * Budget for one lane from its own numbers only.
 * @param {{ landed: number; open: number[]; passRate: number; repairBacklog: number }} lane
 */
export function laneBudget(lane) {
  const demand = lane.landed + lane.open.length + 1;
  const scaled = demand * (lane.passRate / PASS_RATE_TARGET);
  return Math.max(1, Math.round(scaled) - lane.repairBacklog);
}

/**
 * Per-lane health at `now` from normalized PRs (open PRs plus PRs updated in
 * the window). Each lane reads only its own PRs.
 * @param {ReturnType<typeof normalizePr>[]} prs
 */
export function laneHealth(
  prs,
  { now = Date.now(), windowMs = LANE_WINDOW_MS } = {}
) {
  const from = now - windowMs;
  const lanes = {};
  const lane = name =>
    (lanes[name] ??= {
      lane: name,
      pass: 0,
      fail: 0,
      landed: 0,
      streak: 0,
      repairBacklog: 0,
      open: [],
      queued: [],
      waits: [],
      outcomes: [],
    });
  for (const pr of prs) {
    const stats = lane(pr.lane);
    const outcomes = ownOutcomes(pr, { from, to: now });
    stats.outcomes.push(...outcomes);
    if (pr.mergedAt !== null && pr.mergedAt >= from && pr.mergedAt <= now)
      stats.landed += 1;
    if (isOpenAt(pr, now) && !isDraftAt(pr, now)) stats.open.push(pr.number);
    if (isOpenAt(pr, now) && inQueueAt(pr, now)) stats.queued.push(pr.number);
    if (inRepair(pr, now)) stats.repairBacklog += 1;
    const wait = readyToQueueMinutes(pr, from, now);
    if (wait !== null) stats.waits.push(wait);
  }
  const repoWaitMinutes = median(Object.values(lanes).flatMap(s => s.waits));
  for (const stats of Object.values(lanes)) {
    stats.outcomes.sort((a, b) => a.at - b.at);
    stats.pass = stats.outcomes.filter(o => o.pass).length;
    stats.fail = stats.outcomes.length - stats.pass;
    let streak = 0;
    for (
      let i = stats.outcomes.length - 1;
      i >= 0 && !stats.outcomes[i].pass;
      i -= 1
    )
      streak += 1;
    stats.streak = streak;
    stats.passRate =
      (stats.pass + PRIOR_PASS) /
      (stats.pass + stats.fail + PRIOR_PASS + PRIOR_FAIL);
    stats.rawPassRate = stats.outcomes.length
      ? stats.pass / stats.outcomes.length
      : null;
    stats.churning = streak >= CHURN_STREAK;
    stats.waitMinutes = median(stats.waits);
    stats.budget = laneBudget(stats);
    delete stats.waits;
  }
  return { at: now, windowMs, repoWaitMinutes, lanes };
}

const emptyLane = name => ({
  lane: name,
  pass: 0,
  fail: 0,
  landed: 0,
  streak: 0,
  repairBacklog: 0,
  open: [],
  queued: [],
  outcomes: [],
  passRate: PRIOR_PASS / (PRIOR_PASS + PRIOR_FAIL),
  rawPassRate: null,
  churning: false,
  waitMinutes: null,
  budget: 1,
});

export function laneStats(health, name) {
  return health.lanes[name] ?? emptyLane(name);
}

/** @typedef {{ allowed: boolean; lane: string; count: number; cap: number; reason?: string; message?: string }} OpenLaneVerdict */
/** @typedef {{ allowed: boolean; lane: string; streak: number; queued: number; reason?: string; message?: string }} QueueLaneVerdict */

/**
 * Open-PR admission for one publication in its own lane. The subject never
 * counts against itself.
 * @param {{ number?: number; lane: string }} subject
 * @returns {OpenLaneVerdict}
 */
export function openLaneAdmission(subject, health) {
  const stats = laneStats(health, subject.lane);
  const count = stats.open.filter(n => n !== Number(subject.number)).length;
  const base = { lane: subject.lane, count, cap: stats.budget };
  if (count < stats.budget) return { allowed: true, ...base };
  return {
    allowed: false,
    reason: 'lane-budget',
    ...base,
    message: `lane-budget: ${count} non-draft open PRs in the ${subject.lane} lane (budget ${stats.budget} from its last 24h: ${stats.landed} landed, pass rate ${Math.round(stats.passRate * 100)}%, ${stats.repairBacklog} in repair). Land or repair ${subject.lane} PRs first; other lanes are not affected.`,
  };
}

/**
 * Queue admission for one green PR in its own lane.
 * @param {{ number: number; lane: string; lastCommitAt?: number | null; priority?: string | null }} subject
 * @param {ReturnType<typeof normalizePr> | null} [subjectPr] its normalized record
 * @returns {QueueLaneVerdict}
 */
export function queueLaneAdmission(subject, health, subjectPr = null) {
  const stats = laneStats(health, subject.lane);
  const base = {
    lane: subject.lane,
    streak: stats.streak,
    queued: stats.queued.length,
  };
  if (subjectPr) {
    const own = ownOutcomes(subjectPr, {
      from: health.at - health.windowMs,
      to: health.at,
    }).filter(o => !o.pass);
    const last = own.at(-1);
    if (
      own.length >= REPEAT_OFFENDER_FAILURES &&
      (subjectPr.lastCommitAt === null || subjectPr.lastCommitAt <= last.at)
    )
      return {
        allowed: false,
        reason: 'lane-repair',
        ...base,
        message: `lane-repair: #${subject.number} failed its own merge group ${own.length} times in 24h on this head; it goes to the ${subject.lane} repair lane, not back into the shared queue.`,
      };
  }
  const probe = stats.queued.find(n => n !== Number(subject.number));
  if (!subject.priority && stats.churning && probe !== undefined)
    return {
      allowed: false,
      reason: 'lane-churning',
      ...base,
      message: `lane-churning: the ${subject.lane} lane's last ${stats.streak} merge groups failed and #${probe} is its probe in the queue; #${subject.number} waits for that probe so it cannot fail groups ahead of other lanes.`,
    };
  return { allowed: true, ...base };
}

/**
 * Readout rows for every lane with activity, plus any lane named in `lanes`.
 * @param {readonly string[]} [lanes]
 */
export function readoutRows(health, lanes = []) {
  const names = [...new Set([...Object.keys(health.lanes), ...lanes])].sort();
  return names.map(name => {
    const s = laneStats(health, name);
    return {
      lane: name,
      budget: s.budget,
      open: s.open.length,
      queued: s.queued.length,
      landed24h: s.landed,
      passRate: s.rawPassRate,
      outcomes24h: s.pass + s.fail,
      streak: s.streak,
      churning: s.churning,
      repairBacklog: s.repairBacklog,
      waitMinutes: s.waitMinutes === null ? null : Math.round(s.waitMinutes),
    };
  });
}

const PR_FIELDS = `number state isDraft isInMergeQueue createdAt closedAt mergedAt changedFiles labels(first:30){nodes{name}} files(first:100){nodes{path}} commits(last:1){nodes{commit{committedDate}}} timelineItems(last:20,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT,READY_FOR_REVIEW_EVENT,CONVERT_TO_DRAFT_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason} ... on ReadyForReviewEvent{createdAt} ... on ConvertToDraftEvent{createdAt}}}`;

/**
 * GitHub silently returns empty timelineItems for most nodes once a page asks
 * for 100 PRs with timelines (measured 2026-12-19: 64 of 100 empty at
 * first:100, none at first:40), so the snapshot pages at SNAPSHOT_PAGE_SIZE.
 */
export const SNAPSHOT_PAGE_SIZE = 40;
/** Open-PR pages: past this the flat fallback applies, as for one 100-PR page. */
export const OPEN_PAGE_LIMIT = 3;
/** Closed-PR pages: 160 PRs closed in a day covers a heavy landing day. */
export const CLOSED_PAGE_LIMIT = 4;

export const LANE_OPEN_QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:${SNAPSHOT_PAGE_SIZE},after:$after){pageInfo{hasNextPage endCursor} nodes{${PR_FIELDS}}}}}`;
export const LANE_CLOSED_QUERY = `query($q:String!,$after:String){search(query:$q,type:ISSUE,first:${SNAPSHOT_PAGE_SIZE},after:$after){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{${PR_FIELDS}}}}}`;

const hasLaneFields = node =>
  Array.isArray(node?.files?.nodes) &&
  Array.isArray(node?.timelineItems?.nodes);

function snapshotRequests({ repository, now, windowMs }) {
  const [owner, name] = repository.split('/');
  const since = new Date(now - windowMs).toISOString().replace(/\.\d+Z$/, 'Z');
  return [
    {
      key: 'open',
      query: LANE_OPEN_QUERY,
      variables: { owner, name },
      pick: data => data?.repository?.pullRequests,
      limit: OPEN_PAGE_LIMIT,
    },
    {
      key: 'closed',
      query: LANE_CLOSED_QUERY,
      variables: { q: `repo:${repository} is:pr is:closed closed:>=${since}` },
      pick: data => data?.search,
      limit: CLOSED_PAGE_LIMIT,
    },
  ];
}

/**
 * Lane data is trusted only when every node carries files and timeline and
 * queue-merged PRs show their queue events: a merged PR with an empty timeline
 * means GitHub dropped timelines again.
 */
function snapshotFrom(pages, now) {
  const open = pages.open;
  if (!open || !Array.isArray(open.nodes)) return { open: null, prs: null };
  const closed = pages.closed;
  const nodes = [...open.nodes, ...(closed?.nodes ?? [])];
  const merged = nodes.filter(node => node?.mergedAt);
  const blind = merged.filter(node => node?.timelineItems?.nodes?.length === 0);
  if (
    open.pageInfo?.hasNextPage ||
    !closed ||
    !nodes.every(hasLaneFields) ||
    blind.length * 2 > merged.length
  )
    return { open, prs: null };
  return { open, prs: nodes.map(node => normalizePr(node, now)) };
}

function collect(connection, into) {
  if (!connection || !Array.isArray(connection.nodes)) return false;
  into.nodes.push(...connection.nodes);
  into.pageInfo = connection.pageInfo;
  return true;
}

/**
 * Reads the lane snapshot through an injected synchronous GraphQL runner
 * returning { data }. \`open\` is the open-PR connection (nodes from every
 * page read, for the flat fallback count); \`prs\` is null when GitHub returned
 * no lane data or more open PRs than OPEN_PAGE_LIMIT pages.
 */
export function readLaneSnapshot(
  graphql,
  {
    repository = 'JovieInc/Jovie',
    now = Date.now(),
    windowMs = LANE_WINDOW_MS,
  } = {}
) {
  const pages = {};
  for (const request of snapshotRequests({ repository, now, windowMs })) {
    const into = { nodes: [], pageInfo: null };
    let after = null;
    for (let page = 0; page < request.limit; page += 1) {
      let connection;
      try {
        connection = request.pick(
          graphql(request.query, { ...request.variables, after })?.data
        );
      } catch {
        into.pageInfo = null;
        break;
      }
      if (!collect(connection, into)) break;
      if (!connection.pageInfo?.hasNextPage) break;
      after = connection.pageInfo.endCursor;
    }
    pages[request.key] = into.pageInfo ? into : null;
  }
  return snapshotFrom(pages, now);
}

/** {@link readLaneSnapshot} for an async runner (actions/github-script). */
export async function readLaneSnapshotAsync(
  graphql,
  {
    repository = 'JovieInc/Jovie',
    now = Date.now(),
    windowMs = LANE_WINDOW_MS,
  } = {}
) {
  const pages = {};
  for (const request of snapshotRequests({ repository, now, windowMs })) {
    const into = { nodes: [], pageInfo: null };
    let after = null;
    for (let page = 0; page < request.limit; page += 1) {
      let connection;
      try {
        const response = await graphql(request.query, {
          ...request.variables,
          after,
        });
        connection = request.pick(response?.data);
      } catch {
        into.pageInfo = null;
        break;
      }
      if (!collect(connection, into)) break;
      if (!connection.pageInfo?.hasNextPage) break;
      after = connection.pageInfo.endCursor;
    }
    pages[request.key] = into.pageInfo ? into : null;
  }
  return snapshotFrom(pages, now);
}
