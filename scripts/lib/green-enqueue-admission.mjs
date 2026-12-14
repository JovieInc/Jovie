/**
 * Green-to-enqueue admission facts for the liveness observer
 * (scripts/automation-liveness.mjs). That file's size budget never rises, so
 * the per-head required-green timing read and the queue-removal hold live
 * here, next to the enroll-controller policy they mirror.
 *
 * JOV-8788 (2026-11-14): #25253 sat ready, green and CLEAN for 205 minutes
 * while the enroll controller correctly refused it — its exact head had
 * already been removed from the merge queue REENROLL_MAX_REMOVALS times
 * (bounded re-admission, .github/workflows/merge-queue-green-enroll.yml), so
 * only a new head or a human release re-admits it. The dead-man counted the
 * PR as automation silence and filed a false P0. Such a head is held for its
 * owner, like a defect hold or a label hold, not waiting on the automation.
 */
import {
  githubHeaders,
  githubReadFailure,
  readGithubGraphqlResponse,
  readGithubJson,
} from './github-json-read.mjs';

/** Merge-queue failure-hold status context on a head (ci-plan). */
export const FAILURE_HOLD_CONTEXT = 'jovie-queue-failure-hold/v1';

/** Failure-hold classes that need a new head from the PR's owner. */
export const DEFECT_HOLD_CLASSES = new Set([
  'deterministic-source',
  'unclassified',
]);

/**
 * Pairs with REENROLL_MAX_REMOVALS in
 * .github/workflows/merge-queue-green-enroll.yml: after this many queue
 * removals on one unchanged head the controller stops re-admitting it
 * automatically. automation-liveness-green-to-enqueue.test.mjs pins the two
 * constants equal so they cannot drift silently.
 */
export const QUEUE_REMOVAL_REENROLL_MAX = 3;

const MERGEABLE_GREEN = new Set(['CLEAN', 'UNSTABLE', 'HAS_HOOKS']);
const ROSTER_FIELDS =
  'id number state isDraft isInMergeQueue mergeStateStatus baseRefName headRefOid updatedAt';
const LABEL_PREVIEW = 8;
const LABEL_LIMIT = 100;
const UNREADABLE_LABELS = {
  ok: false,
  reason: 'green-enqueue-labels-unreadable',
};

const labelsQuery = limit =>
  `labels(first:${limit}){nodes{name} pageInfo{hasNextPage}}`;
// GitHub returns the last timeline items in timeline order. The newest
// removal determines the actor hold and three after the head exhaust the budget.
const ROSTER_QUERY = `query GreenEnqueueRoster($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:40,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${ROSTER_FIELDS} ${labelsQuery(LABEL_PREVIEW)} commits(last:1){nodes{commit{committedDate}}} timelineItems(last:${QUEUE_REMOVAL_REENROLL_MAX},itemTypes:[REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{... on RemovedFromMergeQueueEvent{createdAt actor{__typename login}}}}}}}}`;
const LABEL_QUERY = `query GreenEnqueueLabels($ids:[ID!]!){nodes(ids:$ids){... on PullRequest{${ROSTER_FIELDS} ${labelsQuery(LABEL_LIMIT)}}}}`;

function readableLabels(labels) {
  return (
    typeof labels?.pageInfo?.hasNextPage === 'boolean' &&
    Array.isArray(labels.nodes) &&
    labels.nodes.every(label => typeof label?.name === 'string')
  );
}

function sameCandidate(initial, fresh) {
  return (
    fresh?.id === initial.id &&
    fresh.number === initial.number &&
    fresh.headRefOid === initial.headRefOid &&
    fresh.updatedAt === initial.updatedAt &&
    fresh.state === initial.state &&
    fresh.isDraft === initial.isDraft &&
    fresh.isInMergeQueue === initial.isInMergeQueue &&
    fresh.baseRefName === initial.baseRefName &&
    fresh.mergeStateStatus === initial.mergeStateStatus
  );
}

/**
 * Read cheap roster metadata first, then hydrate complete labels only on ready
 * candidates with a truncated label page. Both reads share the original deadline.
 */
export async function readGreenEnqueueCandidates(
  receipt,
  { fetchImpl, token, apiUrl, nowMs, timeoutMs }
) {
  const [owner, name] = String(receipt.repo).split('/');
  const base = receipt.branch ?? 'main';
  const signal = AbortSignal.timeout(timeoutMs);
  const post = async (query, variables) => {
    const response = await fetchImpl(`${apiUrl}/graphql`, {
      method: 'POST',
      headers: {
        ...githubHeaders(token),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal,
    });
    const read = await readGithubGraphqlResponse(response, nowMs);
    if (!read.ok)
      return read.reason === 'quota-deferred'
        ? githubReadFailure(read)
        : { ok: false, reason: `green-enqueue-${read.reason}` };
    if (read.body?.errors?.length)
      return { ok: false, reason: 'green-enqueue-unreadable' };
    return read;
  };

  try {
    const roster = await post(ROSTER_QUERY, { owner, name });
    if (!roster.ok) return roster;
    const prs = roster.body?.data?.repository?.pullRequests?.nodes;
    if (!Array.isArray(prs))
      return { ok: false, reason: 'green-enqueue-unreadable' };
    const green = prs.filter(
      pr =>
        pr &&
        !pr.isInMergeQueue &&
        pr.baseRefName === base &&
        MERGEABLE_GREEN.has(pr.mergeStateStatus)
    );
    const ready = green.filter(pr => !pr.isDraft);
    if (ready.some(pr => !readableLabels(pr.labels))) return UNREADABLE_LABELS;
    const truncated = ready.filter(pr => pr.labels.pageInfo.hasNextPage);
    if (!truncated.length) return { ok: true, prs: green };
    if (
      truncated.some(
        pr =>
          typeof pr.id !== 'string' ||
          !pr.id ||
          !/^[0-9a-f]{40}$/.test(pr.headRefOid) ||
          !Number.isFinite(Date.parse(pr.updatedAt))
      )
    )
      return UNREADABLE_LABELS;

    const labels = await post(LABEL_QUERY, { ids: truncated.map(pr => pr.id) });
    if (!labels.ok) return labels;
    const nodes = labels.body?.data?.nodes;
    if (!Array.isArray(nodes) || nodes.length !== truncated.length)
      return UNREADABLE_LABELS;
    const expanded = new Map(nodes.map(pr => [pr?.id, pr]));
    for (const pr of truncated) {
      const fresh = expanded.get(pr.id);
      if (
        !sameCandidate(pr, fresh) ||
        !readableLabels(fresh.labels) ||
        fresh.labels.pageInfo.hasNextPage
      )
        return UNREADABLE_LABELS;
    }
    return {
      ok: true,
      prs: green.map(pr =>
        expanded.has(pr.id) ? { ...pr, labels: expanded.get(pr.id).labels } : pr
      ),
    };
  } catch (error) {
    const timedOut =
      signal.aborted ||
      error?.name === 'TimeoutError' ||
      error?.name === 'AbortError';
    return {
      ok: false,
      reason: timedOut ? 'green-enqueue-timeout' : 'green-enqueue-transport',
    };
  }
}

/**
 * When the exact head turned required-green: the latest success among each
 * required name's check runs (completed_at) and commit statuses (created_at).
 * Null when any required name has no success yet.
 *
 * JOV-8788: run 43163802915 reported green-enqueue-checks-unreadable while
 * its own budget sampler showed the shared-github-token REST budget at
 * 0/5000. A denied or exhausted Actions token must not flip the observation
 * unknown, so these reads retry once unauthenticated, like the run-list
 * observers (JOV-11677); a public read that also fails keeps it red.
 */
export async function requiredGreenAt(
  repo,
  sha,
  checks,
  { fetchImpl, token, apiUrl, nowMs = Date.now() }
) {
  const runs = await readGithubJson(
    `${apiUrl}/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100`,
    { fetchImpl, token, apiUrl, nowMs }
  );
  const statuses = await readGithubJson(
    `${apiUrl}/repos/${repo}/commits/${sha}/status?per_page=100`,
    { fetchImpl, token, apiUrl, nowMs }
  );
  if (!runs.ok || !statuses.ok) {
    const quota = [runs, statuses].find(
      read => !read.ok && read.reason === 'quota-deferred'
    );
    return quota ? githubReadFailure(quota) : { ok: false };
  }
  const latestByCheck = new Map(checks.map(check => [check, -Infinity]));
  const recordSuccess = (name, timestamp) => {
    if (Number.isNaN(name) || !latestByCheck.has(name)) return;
    const time = Date.parse(timestamp ?? '');
    if (Number.isFinite(time) && time > latestByCheck.get(name))
      latestByCheck.set(name, time);
  };
  for (const run of runs.body?.check_runs ?? []) {
    if (run?.conclusion === 'success')
      recordSuccess(run?.name, run.completed_at);
  }
  let hold = null;
  for (const row of statuses.body?.statuses ?? []) {
    if (hold === null && row?.context === FAILURE_HOLD_CONTEXT) hold = row;
    if (row?.state === 'success') recordSuccess(row?.context, row.created_at);
  }
  let greenAt = -Infinity;
  for (const check of checks) {
    const time = latestByCheck.get(check);
    if (!Number.isFinite(time))
      return { ok: true, greenAt: null, holdClass: null };
    greenAt = Math.max(greenAt, time);
  }
  // The merge-queue failure hold is a commit status on the head (ci-plan):
  // description `class=<class>;n=..;run=..`. A real-defect hold needs a new
  // head from its owner; it is reported, not counted as promotion latency.
  const holdClass =
    /(?:^|;)class=([a-z-]+)/.exec(String(hold?.description ?? ''))?.[1] ?? null;
  return {
    ok: true,
    greenAt: Number.isFinite(greenAt) ? greenAt : null,
    holdClass,
  };
}

/**
 * True when the enroll controller will not re-admit this exact head
 * automatically: the newest post-commit queue removal was by a person (only
 * an explicit release re-admits that head), or the head already spent the
 * bounded re-admission budget. Counts removal events newer than the head
 * commit like the controller's removalsOnHead, so a new head resets the
 * hold. A missing timeline cannot certify a hold, so the PR keeps counting
 * and the dead-man stays sensitive.
 */
export function queueRemovalHold(pr) {
  const committedAt = pr?.commits?.nodes?.[0]?.commit?.committedDate;
  const removals = (pr?.timelineItems?.nodes ?? []).filter(
    node => node?.createdAt && (!committedAt || node.createdAt > committedAt)
  );
  if (removals.length === 0) return false;
  const newest = removals.reduce((a, b) =>
    String(a.createdAt) > String(b.createdAt) ? a : b
  );
  const actor = newest.actor;
  const humanDequeue =
    actor?.__typename === 'User' &&
    !/\[bot\]$/i.test(String(actor?.login ?? ''));
  return humanDequeue || removals.length >= QUEUE_REMOVAL_REENROLL_MAX;
}
