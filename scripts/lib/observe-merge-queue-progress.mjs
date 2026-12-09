import { githubHeaders } from './github-json-read.mjs';

const TIMEOUT_MS = 10_000;

/**
 * Dead-man observation for github:jovie:merge-queue-progress (JOV-8706).
 */
export async function observeMergeQueueProgress(
  receipt,
  { fetchImpl, token, nowMs, apiUrl }
) {
  if (!token) return { ok: false, reason: 'merge-queue-token-missing' };
  if (!apiUrl) return { ok: false, reason: 'merge-queue-api-url-missing' };
  const [owner, name] = String(receipt.repo).split('/');
  const branch = receipt.branch ?? 'main';
  const query = `query($owner:String!,$name:String!,$branch:String!){repository(owner:$owner,name:$name){mergeQueue(branch:$branch){entries(first:100){totalCount nodes{enqueuedAt}}} pullRequests(baseRefName:$branch,states:MERGED,first:10,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{mergedAt}}}}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let body;
  try {
    const response = await fetchImpl(`${apiUrl}/graphql`, {
      method: 'POST',
      headers: {
        ...githubHeaders(token),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: { owner, name, branch },
      }),
      signal: controller.signal,
    });
    if (response.status !== 200)
      return { ok: false, reason: `merge-queue-http-${response.status}` };
    body = await response.json();
  } catch (error) {
    return {
      ok: false,
      reason:
        error?.name === 'AbortError'
          ? 'merge-queue-timeout'
          : 'merge-queue-transport',
    };
  } finally {
    clearTimeout(timer);
  }
  const repo = body?.data?.repository;
  const entries = repo?.mergeQueue?.entries;
  if (!repo || body?.errors?.length || !entries)
    return { ok: false, reason: 'merge-queue-unreadable' };
  if (Number(entries.totalCount) === 0)
    return {
      ok: true,
      lastProofAt: new Date(nowMs).toISOString(),
      reason: 'merge-queue-empty',
    };
  const merges = (repo.pullRequests?.nodes ?? [])
    .map(node => Date.parse(node?.mergedAt ?? ''))
    .filter(Number.isFinite);
  const lastMerge = merges.length ? Math.max(...merges) : Number.NaN;
  const enqueued = (entries.nodes ?? [])
    .map(node => Date.parse(node?.enqueuedAt ?? ''))
    .filter(Number.isFinite);
  const waitingSince = enqueued.length ? Math.min(...enqueued) : Number.NaN;
  const proof = Math.max(
    Number.isFinite(lastMerge) ? lastMerge : -Infinity,
    Number.isFinite(waitingSince) ? waitingSince : -Infinity
  );
  if (!Number.isFinite(proof))
    return { ok: false, reason: 'merge-queue-times-unreadable' };
  return {
    ok: true,
    lastProofAt: new Date(proof).toISOString(),
    reason: `${entries.totalCount}-queued`,
  };
}
