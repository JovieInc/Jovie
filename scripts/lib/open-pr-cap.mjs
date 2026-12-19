#!/usr/bin/env node
// Open-PR cap (JOV-17524, Tim 2026-12-18): while JovieInc/Jovie has OPEN_PR_CAP or
// more open non-draft PRs, no agent opens a new shipping PR or marks a draft ready;
// land or close existing ones first. One policy, three callers: pr:open (before
// pr create and before ready/auto-merge), the green-source undraft controller,
// and the Open PR Cap workflow backstop that redrafts over-cap PRs.
//
//   node scripts/lib/open-pr-cap.mjs admit --pr N [--subject-stdin]
//                                                   exit 0 admitted, 75 capped;
//                                                   stdin JSON {title,body,labels,branch,author}
//   node scripts/lib/open-pr-cap.mjs backstop       pull_request_target event:
//                                                   redraft + one comment
//
// api-budget: github-actions-token 30/hr - backstop reads one PR page per opened/ready event (66 open PRs fit one page), plus one redraft and one comment when capped
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { MARKETING_FAST_TRACK_LABEL } from './marketing-fast-track.mjs';

export const OPEN_PR_CAP = 20;
export const CAP_EXIT = 75;
export const CAP_REPOSITORY = 'JovieInc/Jovie';
export const CAP_MARKER = '<!-- jovie-open-pr-cap/v1 -->';
export const CAP_LABEL = 'open-pr-cap';
export const REMEDIATION_LANE_LABEL = 'remediation-lane';
export const CAP_EXEMPT_ISSUES = Object.freeze([
  'JOV-17604',
  'JOV-17597',
  'JOV-17594',
]);

/** @typedef {{ allowed: boolean, count: number | null, cap: number, exemption?: string | null, reason?: string, message?: string }} CapVerdict */
/** @typedef {{ status: number | null, stdout: string, stderr: string }} GhResult */
/** @typedef {(args: string[]) => GhResult} RunGh */

const QUERY = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:100){pageInfo{hasNextPage}nodes{number isDraft}}}}`;

const labelNames = labels =>
  (labels ?? []).map(l => (typeof l === 'string' ? l : (l?.name ?? '')));

/** Why a PR may skip the cap, or null. Mirrors security-pr-lane.yml's security match. */
export function capExemption({
  title = '',
  body = '',
  labels = [],
  branch = '',
  author = '',
} = {}) {
  const names = labelNames(labels);
  if (
    /^(?:app\/)?dependabot(?:\[bot\])?$/i.test(author) ||
    branch.startsWith('dependabot/')
  )
    return 'dependabot';
  if (
    names.includes('security-fast-track') ||
    branch.startsWith('codex-security/') ||
    title.startsWith('[Codex Security]') ||
    /^fix\(security\)/i.test(title) ||
    /\bGHSA-/i.test(title) ||
    /\bGHSA-/i.test(body)
  )
    return 'security';
  if (names.includes(REMEDIATION_LANE_LABEL)) return 'remediation-lane';
  // Tim 2026-12-19: marketing-only PRs ship on their own lane and are not held
  // behind everything else (marketing-pr-lane.yml writes the label).
  if (names.includes(MARKETING_FAST_TRACK_LABEL)) return 'marketing';
  const issue = CAP_EXEMPT_ISSUES.find(id =>
    new RegExp(`\\b${id}\\b`, 'i').test(`${title}\n${branch}`)
  );
  if (issue) return `ci-teardown-p0:${issue}`;
  return null;
}

/**
 * Open non-draft PR numbers from one 100-PR page, or throws when GitHub cannot say.
 * Past 100 open PRs the page is a lower bound: enough only when it already exceeds the cap.
 */
export function nonDraftOpenPrs(graphql, repository = CAP_REPOSITORY) {
  const [owner, name] = repository.split('/');
  const prs = graphql(QUERY, { owner, name })?.data?.repository?.pullRequests;
  if (!prs || !Array.isArray(prs.nodes))
    throw new Error('open-pr-cap: open PR list unreadable');
  const numbers = prs.nodes.filter(pr => !pr.isDraft).map(pr => pr.number);
  if (prs.pageInfo?.hasNextPage && numbers.length <= OPEN_PR_CAP)
    throw new Error('open-pr-cap: more than 100 open PRs; count incomplete');
  return numbers;
}

/**
 * Admission for one publication: a new PR (number unset) or readying PR #number.
 * The subject PR never counts against itself. Unreadable counts fail closed.
 * @returns {CapVerdict}
 */
export function capAdmission(pr, graphql, { cap = OPEN_PR_CAP } = {}) {
  const exemption = capExemption(pr);
  if (exemption) return { allowed: true, exemption, count: null, cap };
  let others;
  try {
    others = nonDraftOpenPrs(graphql).filter(n => n !== Number(pr.number));
  } catch (error) {
    return {
      allowed: false,
      reason: 'open-pr-cap-unknown',
      count: null,
      cap,
      message: `open-pr-cap-unknown: ${error.message}; the cap fails closed. Retry once GitHub answers.`,
    };
  }
  const count = others.length;
  if (count < cap) return { allowed: true, exemption: null, count, cap };
  return {
    allowed: false,
    reason: 'open-pr-cap',
    count,
    cap,
    message: `open-pr-cap: ${count} non-draft open PRs on ${CAP_REPOSITORY} (cap ${cap}). No new shipping PR and no draft goes ready before the count drops below ${cap}: land or close existing PRs first. Exempt: security and Dependabot PRs, the \`${REMEDIATION_LANE_LABEL}\` label, and ${CAP_EXEMPT_ISSUES.join(', ')}.`,
  };
}

/** GraphQL through any gh-compatible runner. @param {RunGh} runGh */
export function graphqlVia(runGh) {
  return (query, variables) => {
    const args = ['api', 'graphql', '-f', `query=${query}`];
    for (const [key, value] of Object.entries(variables))
      if (value !== null && value !== undefined)
        args.push('-f', `${key}=${value}`);
    const result = runGh(args);
    if (result.status !== 0)
      throw new Error(
        (result.stderr || result.stdout || 'graphql request failed')
          .toString()
          .trim()
          .slice(0, 200)
      );
    return JSON.parse(result.stdout);
  };
}

/** pr:open's default cap: the live count through its own GitHub runner. */
export const capVia = github => (subject, repo) =>
  capAdmission(
    subject,
    graphqlVia(args => github(repo, args))
  );

/** Records the verdict; true (after a typed DEFER line) when the cap refuses. */
export function capGate(cap, subject, repo, { record, log }) {
  const verdict = cap(subject, repo);
  record({
    cmd: 'open-pr-cap',
    allowed: verdict.allowed,
    count: verdict.count,
    cap: verdict.cap,
    ...(verdict.exemption ? { exemption: verdict.exemption } : {}),
    ...(verdict.reason ? { reason: verdict.reason } : {}),
    ...(subject.number ? { pr: subject.number } : {}),
  });
  if (!verdict.allowed) log(`DEFER  ${verdict.message}`);
  return !verdict.allowed;
}

export function capComment({ count, cap }, redrafted = true) {
  const exempt = `Security and Dependabot PRs, PRs labelled \`${REMEDIATION_LANE_LABEL}\` and the CI teardown P0s (${CAP_EXEMPT_ISSUES.join(', ')}) are exempt.`;
  return redrafted
    ? [
        CAP_MARKER,
        `Moved back to draft by the open-PR cap: ${count} non-draft PRs are already open on ${CAP_REPOSITORY} (cap ${cap}, JOV-17524).`,
        '',
        `This PR is not closed and nothing on it changed except its draft state. Mark it ready again once the non-draft count is below ${cap}. ${exempt}`,
      ].join('\n')
    : [
        CAP_MARKER,
        `Opened over the open-PR cap: ${count} non-draft PRs are already open on ${CAP_REPOSITORY} (cap ${cap}, JOV-17524). It should be a draft until the count is below ${cap}.`,
        '',
        `The backstop could not return it to draft (its workflow token may not convert PRs to draft), so it is labelled \`${CAP_LABEL}\` instead. Nothing else on it changed and it is not closed. ${exempt}`,
      ].join('\n');
}

const NO_DRAFT_CAPABILITY = /Resource not accessible by integration/i;

/**
 * Backstop for a pull_request_target opened/ready_for_review event. The event payload
 * is a snapshot from before late labels (gh pr create adds them in a second call), so
 * the verdict uses a live read of the PR; an unreadable PR is left unchanged. A
 * non-exempt, non-draft PR over the cap goes back to draft with one marker comment,
 * never closed. When the token cannot convert to draft, it is labelled and commented.
 * @param {any} event @param {RunGh} runGh
 */
export function backstop(event, runGh, log = console.log) {
  const number = event?.pull_request?.number;
  if (!number) {
    log('open-pr-cap: no pull request in the event; nothing to do');
    return { action: 'none' };
  }
  let live;
  try {
    live = readPr(number, runGh);
  } catch (error) {
    log(`open-pr-cap: ${error.message}; leaving #${number} unchanged`);
    return { action: 'none' };
  }
  if (live.state !== 'OPEN' || live.isDraft) {
    log(
      `open-pr-cap: #${number} is not an open non-draft PR now; nothing to do`
    );
    return { action: 'none' };
  }
  const verdict = capAdmission(live, graphqlVia(runGh));
  if (verdict.allowed || verdict.reason !== 'open-pr-cap') {
    log(
      verdict.allowed
        ? `open-pr-cap: #${number} admitted (${verdict.exemption ?? `${verdict.count}/${verdict.cap}`})`
        : `open-pr-cap: ${verdict.message} Leaving #${number} unchanged.`
    );
    return { action: 'none', verdict };
  }
  const n = String(number);
  const repo = ['--repo', CAP_REPOSITORY];
  const undo = runGh(['pr', 'ready', n, '--undo', ...repo]);
  const redrafted = undo.status === 0;
  if (!redrafted && !NO_DRAFT_CAPABILITY.test(undo.stderr || ''))
    throw new Error(
      `open-pr-cap: could not redraft #${n}: ${(undo.stderr || '').trim()}`
    );
  runGh(['pr', 'edit', n, '--add-label', CAP_LABEL, ...repo]);
  const comments = runGh([
    'api',
    `repos/${CAP_REPOSITORY}/issues/${n}/comments?per_page=100`,
    '--jq',
    `[.[] | select(.body | contains("${CAP_MARKER}"))] | length`,
  ]);
  if (comments.status !== 0 || Number(comments.stdout.trim()) === 0)
    runGh([
      'pr',
      'comment',
      n,
      '--body',
      capComment(verdict, redrafted),
      ...repo,
    ]);
  log(
    redrafted
      ? `open-pr-cap: #${n} returned to draft (${verdict.count}/${verdict.cap})`
      : `::warning::open-pr-cap: #${n} is over the cap (${verdict.count}/${verdict.cap}) but convertPullRequestToDraft is not accessible to this token; labelled ${CAP_LABEL} instead`
  );
  return { action: redrafted ? 'redraft' : 'flag', verdict };
}

const API_CLI = fileURLToPath(
  new URL('../../packages/api-client/cli.ts', import.meta.url)
);
/** @type {RunGh} */
const runGhCli = args =>
  spawnSync(
    process.execPath,
    [API_CLI, 'gh', '--priority', 'merge', '--', ...args],
    {
      encoding: 'utf8',
    }
  );

function readPr(number, runGh) {
  const r = runGh([
    'pr',
    'view',
    String(number),
    '--repo',
    CAP_REPOSITORY,
    '--json',
    'number,title,body,labels,headRefName,author,isDraft,state',
  ]);
  if (r.status !== 0) throw new Error(`open-pr-cap: cannot read PR #${number}`);
  const pr = JSON.parse(r.stdout);
  return { ...pr, branch: pr.headRefName, author: pr.author?.login ?? '' };
}

/** @param {string[]} [argv] @param {RunGh} [runGh] */
export function cli(
  argv = process.argv.slice(2),
  runGh = runGhCli,
  log = console.log,
  stdin = () => readFileSync(0, 'utf8')
) {
  const [cmd, ...rest] = argv;
  if (cmd === 'backstop') {
    const event = JSON.parse(
      readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')
    );
    backstop(event, runGh, log);
    return 0;
  }
  if (cmd === 'admit') {
    const number = rest[rest.indexOf('--pr') + 1];
    if (!rest.includes('--pr') || !/^[1-9]\d*$/.test(number ?? '')) {
      log('usage: open-pr-cap.mjs admit --pr N');
      return 2;
    }
    let verdict;
    try {
      const subject = rest.includes('--subject-stdin')
        ? { ...JSON.parse(stdin()), number: Number(number) }
        : readPr(number, runGh);
      verdict = capAdmission(subject, graphqlVia(runGh));
    } catch (error) {
      verdict = {
        allowed: false,
        message: `open-pr-cap-unknown: ${error.message}`,
      };
    }
    log(verdict.allowed ? `open-pr-cap: #${number} admitted` : verdict.message);
    return verdict.allowed ? 0 : CAP_EXIT;
  }
  log('usage: open-pr-cap.mjs <admit --pr N|backstop>');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = cli();
