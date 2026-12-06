// Project existing receipt evidence into the JOV-16525 threadId/event/at/prNumber
// contract. Each immutable file in the spool is one ledger line. Export them
// in event order so retries and out-of-order delivery do not rewrite history.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicPersist } from './atomic-json-receipt.mjs';

const lifecycleEvents = new Map([
  ['opened', 'pr_open'],
  ['enqueued', 'green'],
  ['merged', 'merged'],
  ['done', 'verified_prod'],
  ['ci-failed', 'red_ci'],
  ['ci-failed-after-handoff', 'red_ci'],
  ['queue-eviction', 'merge_blocked'],
  ['dequeued', 'merge_blocked'],
]);

/** @param {any} payload @param {string | undefined} runId @param {string} now */
export function githubLifecycleReceipt(payload, runId, now) {
  const pr = payload.pull_request;
  const action = payload.action;
  if (
    !pr ||
    pr.base?.ref !== 'main' ||
    !pr.head?.repo?.id ||
    pr.head.repo.id !== pr.base?.repo?.id ||
    (!['opened', 'closed'].includes(action) && !runId) ||
    (action === 'closed' && !pr.merged) ||
    (action === 'dequeued' && (pr.state !== 'open' || pr.merged))
  ) {
    return null;
  }

  const merged = action === 'closed';
  return {
    schema: 'jovie-thread-lifecycle-pr-receipt/v1',
    receiptKey: `github:${action}:${pr.number}:${merged ? pr.merge_commit_sha : action === 'opened' ? pr.created_at : runId}`,
    observedAt: merged
      ? pr.merged_at
      : action === 'opened'
        ? pr.created_at
        : now,
    event: {
      event: merged ? 'merged' : action,
      branch: pr.head.ref,
      pr: pr.number,
    },
  };
}

/** @param {any} receipt */
export function threadLifecycleEvent(receipt) {
  if (
    ![
      'jovie-delivery-receipt/v1',
      'jovie-thread-lifecycle-pr-receipt/v1',
    ].includes(receipt?.schema)
  ) {
    return { status: 'unknown', type: receipt?.schema ?? null };
  }
  const source = receipt.event;
  const type = source?.failure || source?.event;
  const event = lifecycleEvents.get(type);
  if (!event) return { status: 'unknown', type: type ?? null };

  const branch = typeof source.branch === 'string' ? source.branch.trim() : '';
  const issue =
    typeof source.issue === 'string' && /^JOV-\d+$/i.test(source.issue)
      ? source.issue.toUpperCase()
      : branch.match(/(?:^|[\W_])(JOV-\d+)(?=$|[\W_])/i)?.[1].toUpperCase();
  const threadId = issue || branch;
  const at = receipt.observedAt;
  const prNumber = source.pr;
  if (
    !threadId ||
    !Number.isSafeInteger(prNumber) ||
    prNumber <= 0 ||
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at))
  ) {
    return { status: 'unmapped', type };
  }
  return { status: 'mapped', event: { threadId, event, at, prNumber } };
}

/** @param {any} receipt @param {string} spool */
export async function persistThreadLifecycleEvent(receipt, spool) {
  if (!receipt) return { status: 'ignored' };
  const result = threadLifecycleEvent(receipt);
  if (result.status !== 'mapped') return result;
  const key = createHash('sha256').update(receipt.receiptKey).digest('hex');
  return atomicPersist(join(spool, `${key}.jsonl`), result.event);
}

/** @param {any[]} receipts */
export function replayThreadLifecycleReceipts(receipts) {
  const counts = { mapped: 0, unknown: 0, unmapped: 0, duplicate: 0 };
  const events = [];
  const seen = new Set();
  for (const receipt of receipts) {
    const result = threadLifecycleEvent(receipt);
    if (result.status === 'mapped') {
      if (receipt.receiptKey && seen.has(receipt.receiptKey)) {
        counts.duplicate++;
        continue;
      }
      if (receipt.receiptKey) seen.add(receipt.receiptKey);
      events.push(result.event);
    }
    counts[result.status]++;
  }
  events.sort(byTime);
  return { events, counts };
}

/** @param {{at: string}} a @param {{at: string}} b */
function byTime(a, b) {
  return Date.parse(a.at) - Date.parse(b.at);
}

/** @param {string[]} argv */
async function main([command, directory, ...extra]) {
  if (!directory || extra.length || !['replay', 'export'].includes(command)) {
    throw new Error(
      'usage: thread-lifecycle-events.mjs replay <receipt-dir> | export <spool-dir>'
    );
  }
  const records = await Promise.all(
    (await readdir(directory))
      .sort()
      .filter(name => name.endsWith(command === 'replay' ? '.json' : '.jsonl'))
      .map(async name =>
        JSON.parse(await readFile(join(directory, name), 'utf8'))
      )
  );
  const { events, counts } =
    command === 'replay'
      ? replayThreadLifecycleReceipts(records)
      : { events: records.sort(byTime), counts: { exported: records.length } };
  for (const event of events) console.log(JSON.stringify(event));
  console.error(JSON.stringify(counts));
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  await main(process.argv.slice(2));
}
