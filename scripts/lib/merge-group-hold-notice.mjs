import { runGh } from '../../packages/api-client/gh.ts';
import { summaryLog } from './merge-group-folded-summaries.mjs';

// api-budget: github-app-core 30/hr - one hold-notice POST and one moved dequeue comment per failed merge-group head, not a poller

const ROLLUP_FAILURE_JOBS = new Set([
  'ci-fast',
  'PR Ready',
  'Product Lane Receipt',
]);
const OWNER_LINE_WRAPPER =
  /^(?:Process completed with exit code|segment-language failed|Source-read guard contracts|Diagnostics:|\[source-guards\]|echo\b|::|##\[|anti-slop|brand-name|attribution-copy|dead-doc-paths|design-rule-homes)/i;

function logBody(line) {
  return line
    .replace(/^(?:[^\t]*\t[^\t]*\t)?(?:\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+)?/, '')
    .replace(/^(?:##\[error\]|::error::)/, '')
    .trim();
}

function errorText(error) {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object') return '';
  return ['message', 'stderr', 'stdout']
    .map(key => {
      const value = error[key];
      if (typeof value === 'string') return value;
      if (value instanceof Uint8Array)
        return Buffer.from(value).toString('utf8');
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

// The owner-facing line is the finding, not the wrapper that says to read
// the output above. #29585's annotation was only "segment-language failed".
export function ownerFailureLine(log) {
  const findings = [];
  for (const raw of String(log ?? '').split('\n')) {
    const body = logBody(raw);
    if (!body || OWNER_LINE_WRAPPER.test(body)) continue;
    if (/\.[a-z0-9]+:\s/i.test(body) || /untagged|baseline \d/.test(body)) {
      findings.push(body.replace(/\s+/g, ' '));
    }
  }
  return findings.at(-1) ?? '';
}

export function ownerFailureNotice({ jobs = [], log = '' } = {}) {
  const failed = (Array.isArray(jobs) ? jobs : []).filter(
    job => job?.conclusion === 'failure' && typeof job.name === 'string'
  );
  const shard = failed.find(
    job =>
      !ROLLUP_FAILURE_JOBS.has(job.name) && /shard|remaining/i.test(job.name)
  );
  const job =
    shard?.name ??
    failed.find(item => !ROLLUP_FAILURE_JOBS.has(item.name))?.name ??
    failed[0]?.name ??
    '';
  return { job, line: ownerFailureLine(log) };
}

export function holdNoticeBody({ head, job, line, runId }) {
  const text = [
    `Held: head ${String(head ?? '').slice(0, 12)} will not re-enter the queue.`,
    `Failing job: ${job || 'unknown'}`,
    line || 'The error line was not in the job log.',
  ].join('\n');
  return `${text}\n<!-- queue-hold ${JSON.stringify({ head, run: runId, job })} -->`;
}

export function holdNoticePosted(comments, head) {
  return (Array.isArray(comments) ? comments : []).some(
    body =>
      typeof body === 'string' &&
      body.includes('queue-hold') &&
      body.includes(String(head ?? ''))
  );
}

export function noticeSuffix(ownerNotice) {
  const job = ownerNotice?.job ? `job ${ownerNotice.job}` : '';
  const line = ownerNotice?.line
    ? String(ownerNotice.line).replace(/\s+/g, ' ').slice(0, 500)
    : '';
  const parts = [job, line].filter(Boolean);
  return parts.length ? `; ${parts.join('; ')}` : '';
}

export function holdDequeueReason(
  structural,
  structuralSource,
  runId,
  head,
  baseSha,
  ownerNotice
) {
  const base = structural
    ? `merge-group failure hold: run ${runId} matched ${structuralSource.path}:${structuralSource.line} in PR head ${String(head).slice(0, 12)} and group diff against ${String(baseSha).slice(0, 12)}`
    : `merge-group failure hold: run ${runId} failed for head ${String(head).slice(0, 12)}`;
  return `${base}${noticeSuffix(ownerNotice)}`;
}

export function ownerNoticeForRun(jobs, run, repository, gh) {
  return readOwnerNotice(jobs, id =>
    gh([
      'run',
      'view',
      String(run.id),
      '--repo',
      repository,
      '--job',
      String(id),
      '--log',
    ])
  );
}

export function readOwnerNotice(jobs, readLog) {
  const selected = ownerFailureNotice({ jobs });
  if (!selected.job) return selected;
  const job = (Array.isArray(jobs) ? jobs : []).find(
    item => item?.conclusion === 'failure' && item.name === selected.job
  );
  if (!Number.isSafeInteger(job?.id) || job.id < 1) return selected;
  try {
    return ownerFailureNotice({ jobs, log: summaryLog(job, readLog(job.id)) });
  } catch {
    return selected;
  }
}

function commentBodies(graphql, repository, number) {
  const [owner, name] = repository.split('/');
  const nodes = graphql(
    'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){comments(last:100){nodes{body}}}}}',
    { owner, name, number }
  )?.repository?.pullRequest?.comments?.nodes;
  if (!Array.isArray(nodes)) {
    throw new Error(
      'merge-group-failure-hold: hold notice comment list is incomplete'
    );
  }
  return nodes.map(node => (typeof node?.body === 'string' ? node.body : ''));
}

/**
 * @param {{ repository: string, number: number, head: string, job?: string, line?: string, runId?: number }} input
 * @param {{ run?: typeof runGh, listComments?: () => Promise<string[]>, graphql?: (query: string, variables: object) => any }} [io]
 */
export async function recordHoldNotice(
  { repository, number, head, job, line, runId },
  { run = runGh, listComments, graphql } = {}
) {
  const bodies = listComments
    ? await listComments()
    : commentBodies(graphql, repository, number);
  if (holdNoticePosted(bodies, head)) return { posted: false };
  const result = await run(
    [
      'api',
      '-X',
      'POST',
      `repos/${repository}/issues/${number}/comments`,
      '-f',
      `body=${holdNoticeBody({ head, job, line, runId })}`,
    ],
    { priority: 'repair' }
  );
  if (result.code !== 0)
    throw new Error(result.stderr || `hold notice failed (${result.code})`);
  return { posted: true };
}

export async function notifyUnqueuedHold(
  recordHold,
  eligible,
  number,
  head,
  ownerNotice,
  runId
) {
  if (!eligible || typeof recordHold !== 'function') return false;
  try {
    const posted = await recordHold({
      number,
      head,
      job: ownerNotice?.job ?? '',
      line: ownerNotice?.line ?? '',
      runId,
    });
    return posted?.posted !== false;
  } catch (error) {
    console.error(
      `::warning::merge-group-failure-hold could not record the hold notice: ${errorText(error).slice(0, 200)}`
    );
    return false;
  }
}

export async function recordDequeueReason(
  { repository, number, code, reason, head },
  { run = runGh, now = () => new Date().toISOString() } = {}
) {
  const record = {
    code,
    reason,
    actor: 'merge-group-failure-hold',
    at: now(),
    head,
    outcome: 'requested',
  };
  const result = await run(
    [
      'api',
      '-X',
      'POST',
      `repos/${repository}/issues/${number}/comments`,
      '-f',
      `body=Dequeue requested (${code}): ${reason}\n<!-- queue-dequeue ${JSON.stringify(record)} -->`,
    ],
    { priority: 'repair' }
  );
  if (result.code !== 0)
    throw new Error(
      result.stderr || `reason recording failed (${result.code})`
    );
}
