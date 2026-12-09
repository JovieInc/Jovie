/**
 * Dead-man for prod-blocking PRs that stay ready but off the merge queue.
 */

import { PROD_BLOCKING_LABEL } from './prod-blocking-shipping-handoff.mjs';

const MERGEABLE_GREEN = new Set(['CLEAN', 'UNSTABLE', 'HAS_HOOKS']);
const STOP_LABELS = new Set(['hold', 'needs-outside-review', 'big-pr']);

/**
 * @param {Array<Record<string, unknown>>} prs
 * @param {{ nowMs?: number, stallMinutes?: number }} [opts]
 */
export function findProdBlockingEnrollStalls(prs, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const stallMs = (opts.stallMinutes ?? 30) * 60_000;
  const stalls = [];
  for (const pr of /** @type {Array<Record<string, unknown>>} */ (prs ?? [])) {
    const labelNodes =
      /** @type {{ nodes?: unknown[] } | unknown[] | undefined} */ (pr.labels);
    const labels = (
      Array.isArray(labelNodes)
        ? labelNodes
        : Array.isArray(labelNodes?.nodes)
          ? labelNodes.nodes
          : []
    ).map(n => {
      if (typeof n === 'string') return n.toLowerCase();
      const row = /** @type {{ name?: string }} */ (n);
      return String(row.name ?? '').toLowerCase();
    });
    if (!labels.includes(PROD_BLOCKING_LABEL)) continue;
    if (pr.isDraft === true) continue;
    if (pr.isInMergeQueue === true) continue;
    const mergeState = String(pr.mergeStateStatus ?? '').toUpperCase();
    if (!MERGEABLE_GREEN.has(mergeState)) continue;
    if (labels.some(name => STOP_LABELS.has(name))) continue;
    const updatedAt = Date.parse(String(pr.updatedAt ?? ''));
    if (!Number.isFinite(updatedAt) || nowMs - updatedAt < stallMs) continue;
    stalls.push({
      number: pr.number,
      updatedAt: pr.updatedAt,
      stallMinutes: Math.round((nowMs - updatedAt) / 60_000),
    });
  }
  return stalls;
}

/**
 * @param {Record<string, unknown>} receipt
 * @param {{ fetchImpl?: typeof fetch, token?: string, nowMs?: number, stallMinutes?: number }} context
 */
export async function observeProdBlockingShippingStall(receipt, context = {}) {
  const {
    fetchImpl = fetch,
    token = '',
    nowMs = Date.now(),
    stallMinutes = Number(receipt.stallMinutes ?? 30),
  } = context;
  const repo = String(receipt.repo ?? 'JovieInc/Jovie');
  const [owner, name] = repo.split('/');
  const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:30,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number isDraft isInMergeQueue mergeStateStatus updatedAt labels(first:20){nodes{name}}}}}}`;
  const response = await fetchImpl('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: token ? `Bearer ${token}` : '',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { owner, name } }),
  });
  if (!response.ok) {
    return { ok: false, reason: `prod-blocking-stall-http-${response.status}` };
  }
  const body = await response.json();
  const prs = body?.data?.repository?.pullRequests?.nodes ?? [];
  const stalls = findProdBlockingEnrollStalls(prs, { nowMs, stallMinutes });
  if (!stalls.length) {
    return {
      ok: true,
      lastProofAt: new Date(nowMs).toISOString(),
      reason: 'no-prod-blocking-enroll-stalls',
    };
  }
  const summary = stalls
    .map(row => `#${row.number}(${row.stallMinutes}m)`)
    .join(', ');
  return {
    ok: false,
    reason: `prod-blocking-enroll-stall-${summary}`,
    url: `https://github.com/${repo}/pulls`,
  };
}
