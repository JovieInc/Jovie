// api-budget: github-actions-token 80/hr - 40 eligible edits per hour, two default-priority reads each, no retries.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';

// Publish only a digest as a PR Ready step name. It binds what the earlier run
// judged about the PR: head, target branch, title, labels and body. Never infer
// them from today's PR API. Base commits stay out on purpose: main moved during
// 73-92% of busy-hour footer edits (JOV-17306). GitHub never re-runs a PR's
// checks just because main moved, so a PR whose own text and code are unchanged
// keeps its verdict here too. PR Ready still re-reads live fleet-rule evidence,
// and the merge queue validates the combined tree.
export function binding(pr) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        pr.number,
        pr.head.sha,
        pr.head.ref,
        pr.base.ref,
        pr.title,
        pr.labels.map(label => label.name).sort(),
        pr.body ?? '',
      ])
    )
    .digest('hex');
}

const start = '<!-- codesmith:footer -->';
const end = '<!-- /codesmith:footer -->';
const assets = 'https://pr-comments-assets.blacksmith.sh/codesmith/proof';
const SECURITY_LABELS = new Set([
  'security-gate:override',
  'security:claimed-external',
]);
const BODY_POLICY_MARKERS = [
  'jovie-auto-ready',
  'linear-claim-key',
  'customer-changelog',
  'jovie-eyes',
  'waiver',
  'Output-check',
  'gate-change',
  'JOV-123',
  '${{ secrets.TEST }}',
];
// Every run-proof button codesmith renders today; an unknown one forces a full
// run until it is added here with a fixture from a real body.
const buttons = {
  show_it_working: { slug: 'show-it-working', alt: 'Show it working', w: 140 },
  prove_it_works: { slug: 'prove-it-works', alt: 'Prove it works', w: 129 },
};
// codesmith leaves the button out of most footers (56 of 59 PRs, Dec 25).
function footer(number, query, variant) {
  let button = '';
  if (query !== undefined) {
    const { slug, alt, w } = buttons[variant];
    const image = `${assets}-${slug}-v2`;
    button = `<a href="https://dashboardbackend.blacksmith.sh/track/run-proof?${query}"><picture><source media="(prefers-color-scheme: dark)" srcset="${image}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="${image}-light.svg"><img alt="${alt}" src="${image}-dark-3x.png" width="${w}" height="28"></picture></a>\n`;
  }
  return `${start}
---
${button}<sup><a href="https://app.blacksmith.sh/JovieInc/codesmith/Jovie/pr/${number}?autoLogin=true&ref=codesmith_pr_footer">Open in [code]smith</a> · Need help on this PR? Tag <code>@codesmith-bot</code> with what you need.</sup>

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
  if (block === footer(number)) return prefix.slice(0, -2);
  const query = block.match(/run-proof\?([^"]+)"/)?.[1];
  if (!query) return null;
  const fields = new URLSearchParams(query);
  // The first renderer wrote no variant field; it was the "Show it working" one.
  const variant = fields.get('variant') ?? 'show_it_working';
  if (!Object.hasOwn(buttons, variant)) return null;
  if (block !== footer(number, query, variant)) return null;
  if (fields.size !== new Set(fields.keys()).size) return null;
  const allowed = {
    expires: /^\d+$/,
    installation_model_id: /^\d+$/,
    pr_number: String(number),
    ref: 'codesmith_pr_footer',
    repository: 'JovieInc/Jovie',
    return_to: `https://github.com/JovieInc/Jovie/pull/${number}`,
    variant,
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

function securityLabelDelta(previousNames, currentNames) {
  const prev = new Set(previousNames.filter(name => SECURITY_LABELS.has(name)));
  const next = new Set(currentNames.filter(name => SECURITY_LABELS.has(name)));
  if (prev.size !== next.size) return true;
  for (const name of prev) if (!next.has(name)) return true;
  return false;
}

function bodyChangeRequiresFullRun(from, to, number) {
  if (from === to) return false;
  const fromOutside = outside(from, number);
  const toOutside = outside(to, number);
  if (fromOutside !== null && toOutside !== null && fromOutside === toOutside)
    return false;
  if (typeof from === 'string' && typeof to === 'string') {
    for (const marker of BODY_POLICY_MARKERS) {
      if (from.includes(marker) !== to.includes(marker)) return true;
    }
  }
  return true;
}

function metadataEventAllowsReuse(payload) {
  const { action, changes, pull_request: pr } = payload;
  if (action === 'synchronize' || action === 'opened') return false;
  if (changes?.base) return false;
  if (!/^[a-f0-9]{40}$/.test(pr.head.sha)) return false;
  if (!pr.title) return false;
  if (action === 'labeled' || action === 'unlabeled') {
    const name = payload.label?.name;
    if (typeof name !== 'string' || !name) return false;
    const current = pr.labels.map(label => label.name);
    const previous =
      action === 'labeled'
        ? current.filter(label => label !== name)
        : [...current, name].sort();
    if (securityLabelDelta(previous, current)) return false;
    return true;
  }
  if (action === 'edited') {
    const keys = Object.keys(changes ?? {});
    if (keys.length === 0) return false;
    if (keys.length === 1 && keys[0] === 'title') return true;
    if (keys.join() === 'title' && changes.title?.from != null) return true;
    if (keys.includes('body')) {
      const from = changes.body?.from;
      if (typeof from !== 'string') return false;
      return !bodyChangeRequiresFullRun(from, pr.body ?? '', pr.number);
    }
    return false;
  }
  if (action === 'reopened') return false;
  return false;
}

/**
 * @param {{ payload: object, repo: string, runId: number }} ctx
 * @param {string} live
 * @param {(path: string) => Promise<object>} read
 */
export async function metadataReuse({ payload, repo, runId }, live, read) {
  const { changes, sender, pull_request: pr } = payload;
  const from = changes?.body?.from;
  const codesmithEdit =
    payload.action === 'edited' &&
    sender?.type === 'Bot' &&
    sender.login === 'blacksmith-sh[bot]' &&
    Object.keys(changes ?? {}).join() === 'body' &&
    typeof from === 'string' &&
    from !== pr.body;
  if (codesmithEdit) {
    const prefix = outside(from, pr.number);
    if (prefix === null || prefix !== outside(pr.body, pr.number))
      return 'full';
  } else if (!metadataEventAllowsReuse(payload)) {
    return 'full';
  }
  if (!/^[a-f0-9]{40}$/.test(live) || !Number.isSafeInteger(runId))
    return 'full';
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
    const strictMarker =
      codesmithEdit && typeof from === 'string'
        ? 'Source inputs ' + binding({ ...pr, body: from })
        : null;
    const sourceInputs = (job?.steps ?? []).filter(step =>
      step.name?.startsWith('Source inputs ')
    );
    const markerOk = strictMarker
      ? sourceInputs.some(
          step => step.name === strictMarker && step.conclusion === 'success'
        )
      : sourceInputs.some(step => step.conclusion === 'success');
    if (
      jobs.length !== total_count ||
      ready.length !== 1 ||
      job.run_id !== run.id ||
      job.head_sha !== pr.head.sha ||
      job.status !== 'completed' ||
      job.conclusion !== run.conclusion ||
      !markerOk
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
  const inputs = binding(payload.pull_request);
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `inputs=${inputs}\nverdict=${verdict}\n`
  );
  console.log(`Source validation decision: ${verdict}`);
}
