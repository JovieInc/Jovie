#!/usr/bin/env node
/**
 * Old-PR rule (Tim 2026-11-22, "Yes, close at 10 days"; JOV-INV-011 v5).
 *
 * An agent PR gets one last repair try at `lastTryDays` old: the
 * `last-repair-try` and `lane-fix-stale` labels, a merge of main so CI runs
 * again, and a comment with its close date. At `closeDays` old it is closed and
 * its Linear issue goes back to Backlog; a PR with no linked issue gets a new
 * Backlog issue so the work stays findable. The branch is kept.
 *
 * Producers come from scripts/lanes/pr-wip-policy.json, the same list the
 * per-agent caps use: Tim's own branches, dependabot and queue refs are exempt.
 * Human holds and PRs already merging (auto-merge armed or in the merge queue,
 * which GitHub does not report as auto-merge) are skipped. A PR that just left
 * either state gets one `dropGraceHours` window to get back in, counted from its
 * first drop near close age, so later drops never extend it. Pure planning is default;
 * `--apply` acts. Any failed action exits 1, so the run reports a repair.
 *
 * api-budget: linear-requests 30/hr - one lookup and one state update (or one create when unlinked) per closed PR, at most maxClosesPerRun per run
 * api-budget: github-app-core 60/hr - open-PR list (2 pages) and one drop-timeline read per main push, plus 3 calls per last try and 1 per close, capped per run
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { linearRequest } from '../lib/linear-cooldown.mjs';
import { JOVIE_TEAM_ID } from '../lib/linear-issue-intake.mjs';
import { extractLinearIdentifier } from '../lib/needs-human-autoclose.mjs';

export const SCHEMA = 'jovie-summer-pr-age-rule/v1';
export const LAST_TRY_LABEL = 'last-repair-try';
export const REPAIR_LABEL = 'lane-fix-stale';
// JOV-17968: `approved-design` parks a design Tim approved; #28221 was closed here.
export const HOLD_LABELS = new Set([
  'hold',
  'gated',
  'incident',
  'approved-design',
]);
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const POLICY_PATH = resolve(ROOT, 'scripts/lanes/pr-wip-policy.json');

/** Mirrors producer_of in scripts/lanes/pr_wip.py. */
export function producerOf(branch) {
  const ref = String(branch ?? '').trim();
  return ref.includes('/') ? ref.split('/', 1)[0].toLowerCase() : '(none)';
}

/** @param {string} [path] */
export function readPolicy(path = POLICY_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function inDropGrace(pr, nowMs, rule) {
  const dropped = Date.parse(pr.droppedAt ?? '');
  return (
    Number.isFinite(dropped) &&
    nowMs - dropped < (rule.dropGraceHours ?? 0) * HOUR_MS
  );
}

/**
 * @param {{number: number, createdAt: string, headRefName: string, labels: string[], autoMerge: boolean, inMergeQueue?: boolean, droppedAt?: string | null}[]} prs
 * @param {{nowMs: number, policy: any}} options
 */
export function planAgeRule(prs, { nowMs, policy }) {
  const rule = policy?.ageRule ?? {};
  if (rule.enabled !== true) return { tries: [], closes: [], disabled: true };
  const exempt = new Set(policy.exemptProducers ?? []);
  const rows = [];
  for (const pr of prs) {
    const producer = producerOf(pr.headRefName);
    const labels = new Set((pr.labels ?? []).map(l => String(l).toLowerCase()));
    if (producer === '(none)' || exempt.has(producer)) continue;
    if ([...labels].some(l => HOLD_LABELS.has(l)) || pr.autoMerge) continue;
    if (pr.inMergeQueue) continue;
    const created = Date.parse(pr.createdAt);
    if (!Number.isFinite(created)) continue;
    const ageDays = (nowMs - created) / DAY_MS;
    rows.push({ ...pr, producer, ageDays, tried: labels.has(LAST_TRY_LABEL) });
  }
  rows.sort((a, b) => b.ageDays - a.ageDays);
  const closes = rows
    .filter(r => r.ageDays >= rule.closeDays && !inDropGrace(r, nowMs, rule))
    .slice(0, rule.maxClosesPerRun);
  const tries = rows
    .filter(
      r =>
        r.ageDays >= rule.lastTryDays && r.ageDays < rule.closeDays && !r.tried
    )
    .slice(0, rule.maxTriesPerRun);
  return { tries, closes, disabled: false };
}

export function closeDate(createdAt, closeDays) {
  return new Date(Date.parse(createdAt) + closeDays * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function tryComment(pr, rule) {
  return [
    `This PR is ${Math.floor(pr.ageDays)} days old, so this is its last repair try: main is merged in and \`${REPAIR_LABEL}\` asks a lane to finish it.`,
    `If it has not merged by ${closeDate(pr.createdAt, rule.closeDays)} (${rule.closeDays} days old), it will be closed and its Linear issue moved back to Backlog. The branch is kept.`,
  ].join('\n\n');
}

export function closeComment(pr, rule, linearNote) {
  return [
    `Closing: this PR is ${Math.floor(pr.ageDays)} days old and did not land after its last repair try (old-PR rule: one last try at ${rule.lastTryDays} days, close at ${rule.closeDays}).`,
    linearNote,
    `The branch \`${pr.headRefName}\` is kept, so nothing is lost: reopen this PR or open a fresh one from main when someone picks the work up again.`,
  ].join('\n\n');
}

/** @typedef {(bin: string, args: string[], options?: object) => {status: number | null, stdout?: string, stderr?: string}} RunCommand */

/** @param {string[]} args @param {RunCommand} [run] */
function gh(args, run = /** @type {RunCommand} */ (spawnSync)) {
  const done = run('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    ok: done.status === 0,
    stdout: done.stdout ?? '',
    stderr: done.stderr ?? '',
  };
}

/** @param {string} repo @param {RunCommand} [run] */
export function listOpenPrs(repo, run = /** @type {RunCommand} */ (spawnSync)) {
  const listed = gh(
    [
      'api',
      '--paginate',
      `repos/${repo}/pulls?state=open&per_page=100`,
      '--jq',
      '.[] | {number, title, createdAt: .created_at, headRefName: .head.ref, labels: [.labels[].name], autoMerge: (.auto_merge != null), body: (.body // "")}',
    ],
    run
  );
  if (!listed.ok)
    throw new Error(`open PR list failed: ${listed.stderr.trim()}`);
  const queued = listMergeQueue(repo, run);
  return listed.stdout
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line))
    .map(pr => ({ ...pr, inMergeQueue: queued.has(pr.number) }));
}

/**
 * PR numbers in the default branch's merge queue. An unreadable queue throws:
 * closing a PR that is merging is worse than skipping one run.
 * @param {string} repo @param {RunCommand} [run]
 */
export function listMergeQueue(
  repo,
  run = /** @type {RunCommand} */ (spawnSync)
) {
  const [owner, name] = repo.split('/');
  const listed = gh(
    [
      'api',
      'graphql',
      '-f',
      `query=query { repository(owner: "${owner}", name: "${name}") { mergeQueue { entries(first: 100) { nodes { pullRequest { number } } } } } }`,
      '--jq',
      '.data.repository.mergeQueue.entries.nodes[].pullRequest.number',
    ],
    run
  );
  if (!listed.ok)
    throw new Error(`merge queue read failed: ${listed.stderr.trim()}`);
  return new Set(listed.stdout.split('\n').filter(Boolean).map(Number));
}

/**
 * Adds `droppedAt` to PRs old enough to close: the first time each left the
 * merge queue or lost auto-merge within `dropGraceHours` of close age or later.
 * Taking the first drop, not the latest, gives a PR one window in its life.
 * GitHub's own `since` filter returned nothing for real drops (jovie#28613), so
 * the timeline is read whole and filtered here.
 * An unreadable timeline throws, like an unreadable queue.
 * @param {any[]} prs
 * @param {{repo: string, rule: any, nowMs: number, run?: RunCommand}} options
 */
export function withQueueDrops(
  prs,
  { repo, rule, nowMs, run = /** @type {RunCommand} */ (spawnSync) }
) {
  const closeAt = pr => Date.parse(pr.createdAt) + rule.closeDays * DAY_MS;
  const old = prs.filter(
    pr => !pr.autoMerge && !pr.inMergeQueue && closeAt(pr) <= nowMs
  );
  if (!rule.dropGraceHours || old.length === 0) return prs;
  const [owner, name] = repo.split('/');
  const fields = old.map(
    pr =>
      `pr${pr.number}: pullRequest(number: ${pr.number}) { timelineItems(last: 100, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT, AUTO_MERGE_DISABLED_EVENT]) { nodes { ... on RemovedFromMergeQueueEvent { createdAt } ... on AutoMergeDisabledEvent { createdAt } } } }`
  );
  const read = gh(
    [
      'api',
      'graphql',
      '-f',
      `query=query { repository(owner: "${owner}", name: "${name}") { ${fields.join(' ')} } }`,
      '--jq',
      '.data.repository',
    ],
    run
  );
  if (!read.ok)
    throw new Error(`queue drop read failed: ${read.stderr.trim()}`);
  const drops = JSON.parse(read.stdout);
  return prs.map(pr => ({
    ...pr,
    droppedAt: drops[`pr${pr.number}`]?.timelineItems.nodes.find(
      drop =>
        Date.parse(drop.createdAt) >=
        closeAt(pr) - rule.dropGraceHours * HOUR_MS
    )?.createdAt,
  }));
}

/**
 * Move the PR's Linear issue to Backlog unless it is already done or canceled.
 * @param {{identifier: string, apiKey?: string, fetchImpl?: typeof fetch}} input
 */
export async function moveIssueToBacklog({
  identifier,
  apiKey,
  fetchImpl = fetch,
}) {
  if (!identifier) return { ok: true, action: 'no-issue' };
  if (!apiKey) return { ok: false, action: 'missing-linear-key' };
  const found = await linearRequest({
    key: apiKey,
    query:
      'query AgeRuleIssue($id: String!) { issue(id: $id) { id state { type } team { states { nodes { id name type } } } } }',
    variables: { id: identifier },
    fetchImpl,
  });
  const issue = found?.data?.data?.issue;
  if (!found?.ok || !issue) return { ok: false, action: 'issue-lookup-failed' };
  if (['completed', 'canceled', 'backlog'].includes(issue.state?.type)) {
    return { ok: true, action: `left-${issue.state.type}` };
  }
  const states = issue.team?.states?.nodes ?? [];
  const backlog =
    states.find(s => s?.name === 'Backlog') ??
    states.find(s => s?.type === 'backlog');
  if (!backlog) return { ok: false, action: 'no-backlog-state' };
  const moved = await linearRequest({
    key: apiKey,
    query:
      'mutation AgeRuleBacklog($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }',
    variables: { id: issue.id, stateId: backlog.id },
    fetchImpl,
  });
  return moved?.ok && moved?.data?.data?.issueUpdate?.success
    ? { ok: true, action: 'moved-to-backlog' }
    : { ok: false, action: 'backlog-update-failed' };
}

export function backlogIssueDescription(pr, repo) {
  return [
    `The old-PR rule closed https://github.com/${repo}/pull/${pr.number} at ${Math.floor(pr.ageDays)} days old. It had no linked Linear issue, so this one keeps the work findable.`,
    `The branch \`${pr.headRefName}\` is kept. Reopen the PR or open a fresh one from main when someone picks it up.`,
  ].join('\n\n');
}

/**
 * Create a Backlog issue for a closed PR that had none linked.
 * @param {{pr: any, repo: string, apiKey?: string, fetchImpl?: typeof fetch}} input
 */
export async function createBacklogIssue({
  pr,
  repo,
  apiKey,
  fetchImpl = fetch,
}) {
  if (!apiKey) return { ok: false, action: 'missing-linear-key' };
  const team = await linearRequest({
    key: apiKey,
    query:
      'query AgeRuleTeam($id: String!) { team(id: $id) { states { nodes { id name type } } } }',
    variables: { id: JOVIE_TEAM_ID },
    fetchImpl,
  });
  const states = team?.data?.data?.team?.states?.nodes ?? [];
  if (!team?.ok) return { ok: false, action: 'team-lookup-failed' };
  const backlog =
    states.find(s => s?.name === 'Backlog') ??
    states.find(s => s?.type === 'backlog');
  if (!backlog) return { ok: false, action: 'no-backlog-state' };
  const created = await linearRequest({
    key: apiKey,
    query:
      'mutation AgeRuleCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier } } }',
    variables: {
      input: {
        teamId: JOVIE_TEAM_ID,
        stateId: backlog.id,
        title: `Finish closed PR #${pr.number}: ${pr.title || pr.headRefName}`,
        description: backlogIssueDescription(pr, repo),
      },
    },
    fetchImpl,
  });
  const issue = created?.data?.data?.issueCreate;
  return created?.ok && issue?.success && issue.issue?.identifier
    ? {
        ok: true,
        action: 'created-backlog',
        identifier: issue.issue.identifier,
      }
    : { ok: false, action: 'backlog-create-failed' };
}

/**
 * @param {{tries: any[], closes: any[]}} plan
 * @param {{repo: string, rule: any, apiKey?: string, run?: RunCommand, fetchImpl?: typeof fetch}} options
 */
export async function applyAgeRule(
  plan,
  {
    repo,
    rule,
    apiKey,
    run = /** @type {RunCommand} */ (spawnSync),
    fetchImpl = fetch,
  }
) {
  const out = { tried: [], closed: [], failed: [] };
  // Adding a label the repo lacks fails, so create it first; the force flag makes this idempotent.
  if (plan.tries.length > 0)
    gh(
      [
        'label',
        'create',
        LAST_TRY_LABEL,
        '--repo',
        repo,
        '--color',
        'd93f0b',
        '--description',
        'Old-PR rule: last repair try before the 10-day close',
        '--force',
      ],
      run
    );
  for (const pr of plan.tries) {
    const label = gh(
      [
        'pr',
        'edit',
        String(pr.number),
        '--repo',
        repo,
        '--add-label',
        `${LAST_TRY_LABEL},${REPAIR_LABEL}`,
      ],
      run
    );
    if (!label.ok) {
      out.failed.push({
        pr: pr.number,
        step: 'label',
        error: label.stderr.trim().slice(0, 200),
      });
      continue;
    }
    // A conflict makes update-branch fail; the lane's conflict repair takes it from there.
    const merged = gh(
      ['api', '-X', 'PUT', `repos/${repo}/pulls/${pr.number}/update-branch`],
      run
    );
    gh(
      [
        'pr',
        'comment',
        String(pr.number),
        '--repo',
        repo,
        '--body',
        tryComment(pr, rule),
      ],
      run
    );
    out.tried.push({ pr: pr.number, mainMerged: merged.ok });
  }
  for (const pr of plan.closes) {
    const identifier = extractLinearIdentifier({
      headRefName: pr.headRefName,
      body: pr.body ?? '',
    });
    const linear = identifier
      ? await moveIssueToBacklog({ identifier, apiKey, fetchImpl })
      : await createBacklogIssue({ pr, repo, apiKey, fetchImpl });
    const linearNote = !identifier
      ? linear.action === 'created-backlog'
        ? `No Linear issue was linked, so ${linear.identifier} was created in Backlog for this work.`
        : `No Linear issue was linked, and creating a Backlog issue failed (${linear.action}).`
      : linear.action === 'moved-to-backlog'
        ? `Its Linear issue ${identifier} is back in Backlog.`
        : `Its Linear issue ${identifier} was left as it was (${linear.action}).`;
    const closed = gh(
      [
        'pr',
        'close',
        String(pr.number),
        '--repo',
        repo,
        '--comment',
        closeComment(pr, rule, linearNote),
      ],
      run
    );
    if (!closed.ok) out.failed.push({ pr: pr.number, step: 'close' });
    else
      out.closed.push({
        pr: pr.number,
        linear: identifier || linear.identifier || null,
        linearAction: linear.action,
      });
    if (!linear.ok)
      out.failed.push({ pr: pr.number, step: `linear:${linear.action}` });
  }
  return out;
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const apply = argv.includes('--apply');
  const repo = env.GH_REPO || 'JovieInc/Jovie';
  const policy = readPolicy();
  const nowMs = Date.now();
  const prs = withQueueDrops(listOpenPrs(repo), {
    repo,
    rule: policy.ageRule,
    nowMs,
  });
  const plan = planAgeRule(prs, { nowMs, policy });
  const summary = {
    schema: SCHEMA,
    apply,
    tries: plan.tries.map(p => p.number),
    closes: plan.closes.map(p => p.number),
  };
  if (apply && !plan.disabled) {
    Object.assign(
      summary,
      await applyAgeRule(plan, {
        repo,
        rule: policy.ageRule,
        apiKey: env.LINEAR_API_KEY,
      })
    );
  }
  process.stdout.write(`${JSON.stringify(summary)}\n`);
  return summary.failed?.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then(
    code => {
      process.exitCode = code;
    },
    error => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  );
}
