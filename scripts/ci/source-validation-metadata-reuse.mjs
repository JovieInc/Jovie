// api-budget: github-actions-token 80/hr - 40 eligible edits per hour, two default-priority reads each, no retries.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';

// Publish only a digest as a PR Ready step name. Bind the event base AND the
// base actually resolved after queueing. Never infer either from today's PR API.
export function binding(pr, live) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        pr.number,
        pr.head.sha,
        pr.head.ref,
        pr.base.ref,
        pr.base.sha,
        live,
        pr.title,
        pr.labels.map(label => label.name).sort(),
        pr.body ?? '',
      ])
    )
    .digest('hex');
}

const start = '<!-- codesmith:footer -->';
const end = '<!-- /codesmith:footer -->';
const assets =
  'https://pr-comments-assets.blacksmith.sh/codesmith/proof-show-it-working-v2';
function footer(number, query) {
  return `${start}
---
<a href="https://dashboardbackend.blacksmith.sh/track/run-proof?${query}"><picture><source media="(prefers-color-scheme: dark)" srcset="${assets}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="${assets}-light.svg"><img alt="Show it working" src="https://pr-comments-assets.blacksmith.sh/codesmith/proof-show-it-working-v2-dark-3x.png" width="140" height="28"></picture></a>
<sup><a href="https://app.blacksmith.sh/JovieInc/codesmith/Jovie/pr/${number}?autoLogin=true&ref=codesmith_pr_footer">Open in [code]smith</a> · Need help on this PR? Tag <code>@codesmith-bot</code> with what you need.</sup>

<!-- codesmith:autofix:disabled -->
${end}`;
}

// Allow the renderer, not arbitrary Markdown between two forgeable comments.
// Unknown fields, extra text (including future policy markers), duplicate or
// partial delimiters invalidate BOTH insertions and removals.
function outside(body, number) {
  if (typeof body !== 'string') return null;
  const index = body.indexOf(start);
  if (index < 0) return body.includes(end) ? null : body;
  const prefix = body.slice(0, index);
  if (prefix.includes(end) || (prefix && !prefix.endsWith('\n\n'))) return null;
  const block = body.slice(index);
  const query = block.match(/run-proof\?([^"]+)"/)?.[1];
  if (!query || block !== footer(number, query)) return null;
  const fields = new URLSearchParams(query);
  if (fields.size !== new Set(fields.keys()).size) return null;
  const allowed = {
    expires: /^\d+$/,
    installation_model_id: /^\d+$/,
    pr_number: String(number),
    ref: 'codesmith_pr_footer',
    repository: 'JovieInc/Jovie',
    return_to: `https://github.com/JovieInc/Jovie/pull/${number}`,
    variant: 'show_it_working',
    signature: /^[a-f0-9]+$/,
  };
  if (
    !fields.has('signature') ||
    !fields.has('expires') ||
    query !== fields.toString()
  )
    return null;
  for (const [key, value] of fields) {
    if (!Object.hasOwn(allowed, key)) return null;
    const rule = allowed[key];
    if (typeof rule === 'string' ? value !== rule : !rule.test(value))
      return null;
  }
  return prefix.slice(0, -2);
}

export async function metadataReuse({ payload, repo, runId }, live, read) {
  const { changes, sender, pull_request: pr } = payload;
  const from = changes?.body?.from;
  if (
    payload.action !== 'edited' ||
    sender?.type !== 'Bot' ||
    sender.login !== 'blacksmith-sh[bot]' ||
    Object.keys(changes ?? {}).join() !== 'body' ||
    pr.base.sha !== live ||
    !/^[a-f0-9]{40}$/.test(live) ||
    !/^[a-f0-9]{40}$/.test(pr.head.sha) ||
    !Number.isSafeInteger(runId) ||
    !pr.title ||
    from === pr.body
  )
    return 'full';
  const prefix = outside(from, pr.number);
  if (prefix === null || prefix !== outside(pr.body, pr.number)) return 'full';
  try {
    // Do not filter by completion or success. An unfinished or cancelled run
    // must shadow older greens. Actions jobs are GitHub's workflow check runs.
    const root = `repos/${repo}/actions`;
    const data = await read(
      `${root}/workflows/source-validation.yml/runs?head_sha=${pr.head.sha}&event=pull_request&per_page=100`
    );
    const run = data.workflow_runs
      .filter(row => row.id !== runId)
      .sort((a, b) => b.id - a.id)[0];
    if (
      !run ||
      !Number.isSafeInteger(run.id) ||
      run.id >= runId ||
      run.status !== 'completed' ||
      run.path !== '.github/workflows/source-validation.yml' ||
      run.event !== 'pull_request' ||
      run.head_sha !== pr.head.sha ||
      run.head_branch !== pr.head.ref ||
      !['success', 'failure'].includes(run.conclusion)
    )
      return 'full';
    if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1)
      return 'full';
    const { jobs, total_count } = await read(
      `${root}/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
    );
    const ready = jobs.filter(job => job.name === 'PR Ready');
    const [job] = ready;
    const marker = 'Source inputs ' + binding({ ...pr, body: from }, live);
    if (
      jobs.length !== total_count ||
      ready.length !== 1 ||
      job.run_id !== run.id ||
      job.head_sha !== pr.head.sha ||
      job.status !== 'completed' ||
      job.conclusion !== run.conclusion ||
      !job.steps.some(
        step => step.name === marker && step.conclusion === 'success'
      )
    )
      return 'full';
    return job.conclusion;
  } catch {
    return 'full';
  }
}

async function readActions(path) {
  const result = await runGh(['api', path], {
    priority: 'default',
    maxAttempts: 1,
    maxWaitMs: 0,
  });
  if (result.code !== 0) throw Error('Source proof unavailable');
  return JSON.parse(result.stdout);
}

if (import.meta.main) {
  const payload = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')
  );
  const live = process.env.LIVE_BASE;
  const verdict = await metadataReuse(
    {
      payload,
      repo: process.env.GITHUB_REPOSITORY,
      runId: Number(process.env.GITHUB_RUN_ID),
    },
    live,
    readActions
  );
  const inputs = binding(payload.pull_request, live);
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `inputs=${inputs}\nverdict=${verdict}\n`
  );
  console.log(`Source validation decision: ${verdict}`);
}
