/** Estimate merge-queue landing batch sizes from recent main commits (JOV-18432). */

const PR_TRAILER = /\(#(\d+)\)\s*$/;

/**
 * Group consecutive squash merges that share the same committed-at second.
 *
 * @param {Array<{ sha: string, committedAt: string, message: string }>} commits newest first
 */
export function groupLandingBatches(commits) {
  const batches = [];
  let current = /** @type {typeof commits} */ ([]);

  for (const commit of commits) {
    const second = String(commit.committedAt ?? '').slice(0, 19);
    const hasPr = PR_TRAILER.test(
      String(commit.message ?? '').split('\n')[0] ?? ''
    );
    if (!hasPr) {
      if (current.length > 0) {
        batches.push(current);
        current = [];
      }
      continue;
    }
    const prevSecond = current[0]
      ? String(current[0].committedAt ?? '').slice(0, 19)
      : null;
    if (current.length === 0 || second === prevSecond) {
      current.push(commit);
      continue;
    }
    batches.push(current);
    current = [commit];
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * @param {number[]} sizes
 */
export function summarizeBatchSizes(sizes) {
  const sorted = [...sizes].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) {
    return { count: 0, median: 0, p95: 0, max: 0, sizes: [] };
  }
  const median = sorted[Math.floor((n - 1) / 2)];
  const p95Index = Math.min(n - 1, Math.ceil(n * 0.95) - 1);
  return {
    count: n,
    median,
    p95: sorted[p95Index],
    max: sorted[n - 1],
    sizes: sorted,
  };
}

/**
 * @param {Array<{ sha: string, committedAt: string, message: string }>} commits
 */
export function measureLandingBatchSizes(commits) {
  const batches = groupLandingBatches(commits);
  const sizes = batches.map(batch => batch.length);
  return {
    schema: 'jovie-merge-queue-batch-stats/v1',
    ...summarizeBatchSizes(sizes),
    batches: batches.map(batch => ({
      size: batch.length,
      shas: batch.map(entry => entry.sha),
      prs: batch.map(
        entry =>
          PR_TRAILER.exec(String(entry.message ?? '').split('\n')[0])?.[1]
      ),
    })),
  };
}
