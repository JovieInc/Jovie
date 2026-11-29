// api-budget: github-app-graphql 120/hr - event-driven queue snapshots, ordinarily one page per Green Enroll wake
import { writeFileSync } from 'node:fs';

const HOUR_MS = 3_600_000;
export const MANUAL_JUMP_RECEIPT = 'manual-queue-jumps';

const QUEUE_QUERY = `query ManualQueueJumps($owner: String!, $repo: String!, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    mergeQueue(branch: "main") {
      entries(first: 100, after: $cursor) {
        nodes { id position enqueuedAt enqueuer { __typename login } pullRequest { number } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

export async function readManualQueueJumps(graphql, { owner, repo, appSlug }) {
  if (!appSlug) throw new Error('Green Enroll app identity unavailable');
  const entries = [];
  const cursors = new Set();
  let cursor = null;
  // Bound one snapshot to 500 entries. Partial inventories do not support a
  // clean observation.
  for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
    const data = await graphql(QUEUE_QUERY, { owner, repo, cursor });
    const page = data?.repository?.mergeQueue?.entries;
    if (!Array.isArray(page?.nodes) || !page.pageInfo) {
      throw new Error('Native merge queue snapshot unavailable');
    }
    entries.push(...page.nodes);
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    if (page.pageInfo.hasNextPage && (!cursor || cursors.has(cursor))) {
      throw new Error('Native merge queue cursor did not advance');
    }
    if (!cursor) break;
    cursors.add(cursor);
  }
  if (cursor)
    throw new Error('Native merge queue exceeded snapshot page budget');

  entries.sort((a, b) => a.position - b.position);
  if (
    new Set(entries.map(entry => entry.id)).size !== entries.length ||
    entries.some((entry, index) => entry.position !== index + 1)
  ) {
    throw new Error('Native merge queue changed while being read');
  }
  return detectManualQueueJumps(entries, appSlug);
}

export async function observeManualQueueJumps(receiptPath) {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  const appSlug = process.env.GREEN_ENROLL_APP_SLUG;
  const token = process.env.GH_TOKEN;
  if (!owner || !repo || !token || !appSlug) {
    throw new Error('Green Enroll observer environment incomplete');
  }
  const { createGitHubClient } = await import(
    '../../packages/api-client/github.ts'
  );
  const client = createGitHubClient({ token });
  const signal = AbortSignal.timeout(15_000);
  const jumps = await readManualQueueJumps(
    (query, variables) =>
      client.graphql(query, variables, {
        priority: 'report',
        signal,
        timeoutMs: 5_000,
        maxAttempts: 1,
        maxWaitMs: 0,
      }),
    { owner, repo, appSlug }
  );
  if (jumps.length === 0) {
    console.log('Manual queue jumps in this snapshot: 0');
    return false;
  }
  const receipt = JSON.stringify({
    observedAt: new Date().toISOString(),
    jumps,
  });
  console.log(`::warning title=Manual merge-queue jumps detected::${receipt}`);
  writeFileSync(receiptPath, receipt);
  return true;
}

// Compare each entry to the oldest entry behind it. Equal timestamps do not
// establish a jump. An unknown actor can be displaced, but cannot be blamed.
export function detectManualQueueJumps(entries, appSlug) {
  const jumps = [];
  let oldestBehind = null;
  for (const entry of [...entries].reverse()) {
    const at = Date.parse(entry.enqueuedAt);
    if (!Number.isFinite(at)) continue;
    const actor = entry.enqueuer;
    if (
      oldestBehind &&
      at > Date.parse(oldestBehind.enqueuedAt) &&
      actor?.login &&
      // GitHub GraphQL omits the REST "[bot]" suffix.
      !(actor.__typename === 'Bot' && actor.login === appSlug)
    ) {
      jumps.push({
        entryId: entry.id,
        prNumber: entry.pullRequest.number,
        position: entry.position,
        enqueuedAt: entry.enqueuedAt,
        enqueuer: actor.login,
        displacedPrNumber: oldestBehind.pullRequest.number,
        displacedEnqueuedAt: oldestBehind.enqueuedAt,
      });
    }
    if (!oldestBehind || at < Date.parse(oldestBehind.enqueuedAt)) {
      oldestBehind = entry;
    }
  }
  return jumps.reverse();
}

// Group by first observation, since an old jump can first become visible to
// this detector well after enqueue. Count each native entry once across wakes.
export function summarizeManualQueueJumps(receipts, nowMs) {
  if (!receipts) return null;
  const firstSeen = new Map();
  for (const receipt of receipts) {
    const observedAt = Date.parse(receipt.observedAt);
    if (!Number.isFinite(observedAt) || observedAt > nowMs) continue;
    for (const jump of receipt.jumps) {
      const previous = firstSeen.get(jump.entryId) ?? Infinity;
      firstSeen.set(jump.entryId, Math.min(previous, observedAt));
    }
  }
  const counts = Array(24).fill(0);
  for (const at of firstSeen.values()) {
    const hoursAgo = Math.floor((nowMs - at) / HOUR_MS);
    if (hoursAgo < counts.length) counts[hoursAgo] += 1;
  }
  return {
    manual_queue_jumps_per_hour: counts[0],
    peakHourlyCount24h: Math.max(...counts),
  };
}
