#!/usr/bin/env node
// Open-PR admission. JOV-17524 (Tim 2026-12-18) started as one flat cap: at
// OPEN_PR_CAP or more open non-draft PRs nothing new opened or went ready.
// JOV-17672 (Tim 2026-12-19: "should that then stop the marketing PRs from
// landing because there's 25 open macOS PRs?") replaces the flat count with
// per-lane admission (scripts/lib/lane-admission.mjs): each PR is classified
// by its paths (scripts/lib/pr-lanes.mjs) and counted only against its own
// lane's budget, computed from that lane's last 24h. The flat count survives
// only as the fail-closed fallback when GitHub returns no lane data; a hold
// from that fallback is a cross-lane hold, recorded as reason open-pr-cap.
// One policy, three callers: pr:open (before pr create and before
// ready/auto-merge), the green-source undraft controller, and the Open PR Cap
// workflow backstop that redrafts over-budget PRs.
//
//   node scripts/lib/open-pr-cap.mjs admit --pr N [--subject-stdin]
//                                                   exit 0 admitted, 75 capped;
//                                                   stdin JSON {title,body,labels,branch,author,files?}
//   node scripts/lib/open-pr-cap.mjs backstop       pull_request_target event:
//                                                   redraft + one comment
//
// api-budget: github-actions-token 30/hr - backstop reads one lane snapshot (one or two GraphQL pages, cost 8 each) per opened/ready event, plus one redraft and one comment when capped
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  laneHealth,
  openLaneAdmission,
  readLaneSnapshot,
} from './lane-admission.mjs';
import { MARKETING_FAST_TRACK_LABEL } from './marketing-fast-track.mjs';
import { restOpenPrs, withRestFallback } from './open-pr-rest.mjs';
import { classifyPrLane, LANES } from './pr-lanes.mjs';

export const OPEN_PR_CAP = 20;
export const CAP_EXIT = 75;
export const CAP_REPOSITORY = 'JovieInc/Jovie';
export const CAP_MARKER = '<!-- jovie-open-pr-cap/v1 -->';
export const CAP_LABEL = 'open-pr-cap';
export const REMEDIATION_LANE_LABEL = 'remediation-lane';
// JOV-17968: a PR carrying a design Tim approved is parked, not counted.
export const APPROVED_DESIGN_LABEL = 'approved-design';
// JOV-17672/JOV-17680 (Tim 2026-12-20): the per-lane admission stack that
// replaces this flat count is exempt from it, so the fix is not held by the cap.
export const CAP_EXEMPT_ISSUES = Object.freeze([
  'JOV-17604',
  'JOV-17597',
  'JOV-17594',
  'JOV-17672',
  'JOV-17680',
]);
// Tim 2026-12-20: Golden Path, compounding fixes, and CI skip the cap.
// Same match as the teardown keys: the issue id in the title or branch, not
// the body, and not a label, a bypass flag, or a pull-request number.
export const GOLDEN_PATH_EXEMPT_ISSUES = Object.freeze([
  'JOV-17307',
  'JOV-17656',
  'JOV-11623',
]);
export const CI_COMPOUNDING_EXEMPT_ISSUES = Object.freeze([
  'JOV-17524',
  'JOV-17682',
  'JOV-17679',
  'JOV-17653',
  'JOV-17306',
  'TIM-181',
  'JOV-8258',
  'JOV-17405',
]);
// No-key heads that are still this class. One slot stays empty for the later
// OIDC packaging PR. Exact branch equality, not a prefix and not a number.
export const CI_COMPOUNDING_ALLOWLIST = Object.freeze([
  'tim/jov-asr036-pr-open-parity',
  'fix/story-evidence-shard-cap',
  'fix/staging-result-honest-outcomes',
  null,
]);

/** @typedef {{ allowed: boolean, count: number | null, cap: number, exemption?: string | null, reason?: string, message?: string, lane?: string, mode?: 'lane' | 'flat-fallback' }} CapVerdict */
/** @typedef {{ status: number | null, stdout: string, stderr: string }} GhResult */
/** @typedef {(args: string[]) => GhResult} RunGh */

const QUERY = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:100){pageInfo{hasNextPage}nodes{number isDraft}}}}`;

const labelNames = labels =>
  (labels ?? []).map(l => (typeof l === 'string' ? l : (l?.name ?? '')));

const issueInTitleOrBranch = (ids, title, branch) =>
  ids.find(id => new RegExp(`\\b${id}\\b`, 'i').test(`${title}\n${branch}`));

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
  if (names.includes(APPROVED_DESIGN_LABEL)) return 'approved-design';
  // Tim 2026-12-19: marketing-only PRs ship on their own lane and are not held
  // behind everything else (marketing-pr-lane.yml writes the label).
  if (names.includes(MARKETING_FAST_TRACK_LABEL)) return 'marketing';
  const issue = issueInTitleOrBranch(CAP_EXEMPT_ISSUES, title, branch);
  if (issue) return `ci-teardown-p0:${issue}`;
  const golden = issueInTitleOrBranch(GOLDEN_PATH_EXEMPT_ISSUES, title, branch);
  if (golden) return `golden-path:${golden}`;
  if (/\bgolden[- ]path\b/i.test(`${title}\n${branch}`)) return 'golden-path';
  const compounding = issueInTitleOrBranch(
    CI_COMPOUNDING_EXEMPT_ISSUES,
    title,
    branch
  );
  if (compounding) return `ci-compounding:${compounding}`;
  if (branch.startsWith('compounding/')) return 'ci-compounding:compounding';
  if (CI_COMPOUNDING_ALLOWLIST.some(listed => listed && listed === branch))
    return 'ci-compounding:allowlist';
  return null;
}

function exemptionNotice() {
  return `Security and Dependabot PRs, PRs labelled \`${REMEDIATION_LANE_LABEL}\` or \`${APPROVED_DESIGN_LABEL}\`, marketing fast-track PRs, the CI teardown P0s (${CAP_EXEMPT_ISSUES.join(', ')}), Golden Path (${GOLDEN_PATH_EXEMPT_ISSUES.join(', ')}, or golden-path in the title or branch), and CI compounding (${CI_COMPOUNDING_EXEMPT_ISSUES.join(', ')}, a compounding/ branch, or the no-key allowlist) are exempt.`;
}

function nonDraftNumbers(prs) {
  if (!prs || !Array.isArray(prs.nodes))
    throw new Error('open-pr-cap: open PR list unreadable');
  const numbers = prs.nodes.filter(pr => !pr.isDraft).map(pr => pr.number);
  if (prs.pageInfo?.hasNextPage && numbers.length <= OPEN_PR_CAP)
    throw new Error('open-pr-cap: more than 100 open PRs; count incomplete');
  return numbers;
}

/**
 * Open non-draft PR numbers from one 100-PR page, or throws when GitHub cannot say.
 * Past 100 open PRs the page is a lower bound: enough only when it already exceeds the cap.
 */
export function nonDraftOpenPrs(graphql, repository = CAP_REPOSITORY) {
  const [owner, name] = repository.split('/');
  return nonDraftNumbers(
    graphql(QUERY, { owner, name })?.data?.repository?.pullRequests
  );
}

/** The subject's lane: its own file list, else its open-PR record, else shared. */
export function subjectLane(pr, prs) {
  if (Array.isArray(pr.files) && pr.files.length > 0)
    return classifyPrLane(pr.files).lane;
  const known = (prs ?? []).find(o => o.number === Number(pr.number));
  return known?.lane ?? LANES.SHARED;
}

/** @returns {CapVerdict} */
function flatAdmission(pr, open, cap) {
  let others;
  try {
    others = nonDraftNumbers(open).filter(n => n !== Number(pr.number));
  } catch (error) {
    return {
      allowed: false,
      reason: 'open-pr-cap-unknown',
      count: null,
      cap,
      mode: 'flat-fallback',
      message: `open-pr-cap-unknown: ${error.message}; the cap fails closed. Retry once GitHub answers.`,
    };
  }
  const count = others.length;
  if (count < cap)
    return {
      allowed: true,
      exemption: null,
      count,
      cap,
      mode: 'flat-fallback',
    };
  return {
    allowed: false,
    reason: 'open-pr-cap',
    count,
    cap,
    mode: 'flat-fallback',
    message: `open-pr-cap: ${count} non-draft open PRs on ${CAP_REPOSITORY} (cap ${cap}). Lane data was unreadable, so the flat fallback applies (a cross-lane hold, JOV-17672). No new shipping PR and no draft goes ready before the count drops below ${cap}: land or close existing PRs first. ${exemptionNotice()}`,
  };
}

/**
 * Admission for one publication: a new PR (number unset) or readying PR #number.
 * Exempt PRs skip it. Otherwise the PR counts only against its own lane's
 * budget; without lane data the flat cap decides, and an unreadable count
 * fails closed. When GraphQL returns no open list, `restOpen` (if given) reads
 * it over REST for the flat count. The subject PR never counts against itself.
 * @returns {CapVerdict}
 */
export function capAdmission(
  pr,
  graphql,
  { cap = OPEN_PR_CAP, now = Date.now(), restOpen = null } = {}
) {
  const exemption = capExemption(pr);
  if (exemption) return { allowed: true, exemption, count: null, cap };
  let snapshot;
  try {
    snapshot = readLaneSnapshot(graphql, { repository: CAP_REPOSITORY, now });
  } catch {
    return flatAdmission(pr, withRestFallback(null, restOpen), cap);
  }
  if (!snapshot.prs)
    return flatAdmission(pr, withRestFallback(snapshot.open, restOpen), cap);
  const lane = subjectLane(pr, snapshot.prs);
  const verdict = openLaneAdmission(
    { number: pr.number, lane },
    laneHealth(snapshot.prs, { now })
  );
  return { ...verdict, exemption: null, mode: 'lane' };
}

export function readySlot(pr, health, self, open) {
  if (
    capExemption({
      ...pr,
      author: pr.author?.login,
      branch: pr.headRefName,
      labels: pr.labels.nodes,
    })
  )
    return null;
  if (!health || !self) {
    if (!labelNames(pr.labels.nodes).includes(CAP_LABEL))
      return flatAdmission(pr, open, OPEN_PR_CAP);
  }
  if (!self || !self.open || self.isDraft) {
    return {
      allowed: false,
      reason: 'lane-unknown',
      lane: 'unknown',
      message: 'No live ready admission record',
    };
  }
  const stats = health.lanes[self.lane];
  const seat = stats.slots.findIndex(slot => slot.number === self.number);
  if (seat >= 0 && seat < stats.budget) return null;
  const verdict = openLaneAdmission(self, health);
  return verdict.allowed ? null : verdict;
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
export const capVia = github => (subject, repo) => {
  const runGh = args => github(repo, args);
  return capAdmission(subject, graphqlVia(runGh), {
    restOpen: () => restOpenPrs(runGh),
  });
};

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
    ...(verdict.lane ? { lane: verdict.lane } : {}),
    ...(verdict.mode ? { mode: verdict.mode } : {}),
    ...(subject.number ? { pr: subject.number } : {}),
  });
  if (!verdict.allowed) log(`DEFER  ${verdict.message}`);
  return !verdict.allowed;
}

/** Verdict reasons the backstop answers by redrafting. */
export const REDRAFT_REASONS = Object.freeze(['open-pr-cap', 'lane-budget']);

/** @param {{ count: number | null, cap: number, lane?: string, reason?: string }} verdict */
export function capComment({ count, cap, lane, reason }, redrafted = true) {
  const byLane = reason === 'lane-budget';
  const over = byLane
    ? `${count} non-draft PRs are already open in the \`${lane}\` lane (budget ${cap} from that lane's last 24h of merge-group results, JOV-17672). Other lanes are not counted.`
    : `${count} non-draft PRs are already open on ${CAP_REPOSITORY} (cap ${cap}, JOV-17524). Lane data was unreadable, so the flat fallback applied.`;
  const below = byLane
    ? `the ${lane} lane lands or repairs PRs and its count is below budget`
    : `the non-draft count is below ${cap}`;
  const exempt = exemptionNotice();
  return redrafted
    ? [
        CAP_MARKER,
        `Moved back to draft by ${byLane ? 'lane admission' : 'the open-PR cap'}: ${over}`,
        '',
        `This PR is not closed and nothing on it changed except its draft state. Mark it ready again once ${below}. ${exempt}`,
      ].join('\n')
    : [
        CAP_MARKER,
        `Opened over ${byLane ? 'its lane budget' : 'the open-PR cap'}: ${over} It should be a draft until ${below}.`,
        '',
        `The backstop could not return it to draft (its workflow token may not convert PRs to draft), so it is labelled \`${CAP_LABEL}\` instead. Nothing else on it changed and it is not closed. ${exempt}`,
      ].join('\n');
}

const NO_DRAFT_CAPABILITY = /Resource not accessible by integration/i;

/**
 * Backstop for a pull_request_target opened/ready_for_review event. The event payload
 * is a snapshot from before late labels (gh pr create adds them in a second call), so
 * the verdict uses a live read of the PR; an unreadable PR is left unchanged. A
 * non-exempt, non-draft PR over its lane budget (or the flat fallback) goes back to
 * draft with one marker comment, never closed. When the token cannot convert to
 * draft, it is labelled and commented.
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
  const verdict = capAdmission(live, graphqlVia(runGh), {
    restOpen: () => restOpenPrs(runGh),
  });
  if (verdict.allowed || !REDRAFT_REASONS.includes(verdict.reason)) {
    if (verdict.allowed && labelNames(live.labels).includes(CAP_LABEL)) {
      const cleared = runGh([
        'pr',
        'edit',
        String(number),
        '--remove-label',
        CAP_LABEL,
        '--repo',
        CAP_REPOSITORY,
      ]);
      if (cleared.status !== 0)
        throw new Error(
          `open-pr-cap: could not clear admission label on #${number}`
        );
    }
    log(
      verdict.allowed
        ? `open-pr-cap: #${number} admitted (${verdict.exemption ?? `${verdict.lane ? `${verdict.lane} ` : ''}${verdict.count}/${verdict.cap}`})`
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
  const marked = runGh(['pr', 'edit', n, '--add-label', CAP_LABEL, ...repo]);
  if (marked.status !== 0)
    throw new Error(`open-pr-cap: could not record admission on #${n}`);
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
  const tally = `${verdict.lane ? `${verdict.lane} ` : ''}${verdict.count}/${verdict.cap}`;
  log(
    redrafted
      ? `open-pr-cap: #${n} returned to draft (${tally})`
      : `::warning::open-pr-cap: #${n} is over the cap (${tally}) but convertPullRequestToDraft is not accessible to this token; labelled ${CAP_LABEL} instead`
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
  stdin = () => readFileSync(0, 'utf8'),
  readEvent = () =>
    JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
) {
  const [cmd, ...rest] = argv;
  if (cmd === 'backstop') {
    const result = backstop(readEvent(), runGh, log);
    return result.action === 'flag' ? 1 : 0;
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
      verdict = capAdmission(subject, graphqlVia(runGh), {
        restOpen: () => restOpenPrs(runGh),
      });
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
