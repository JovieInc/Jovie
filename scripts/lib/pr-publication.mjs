// Shared publication transport and qualified repair priority, owned by pr-open.
// api-budget: github-user-core 300/hr - existing on-demand publication/read calls, at most 30 per update
// api-budget: github-user-graphql 100/hr - existing on-demand publication metadata, at most 20 per update
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { section } from '../pr-fleet-rules.mjs';
import {
  hasGreenSourceHold,
  withVerifiedDraftPush,
} from './auto-ready-green-drafts.mjs';
import {
  hasControlledProofMarker,
  hasParkMarker,
} from './auto-ready-provenance.mjs';
import { classifyCiRisk, loadCiHarnessManifest } from './ci-harness.mjs';
import { withRestFallback } from './gh-pr-rest.mjs';
import { isRepairPr } from './preflight-changed.mjs';

/** Called only after all body/diff gates pass. Reuse the existing repair reserve for
 * evidence-qualified corrections on canonical correctness/control-plane surfaces.
 * This changes request priority, never the bucket, balance, checks or attempt bound.
 * @param {{title: string, body: string, labels: string[], files: {filename: string}[], evidence?: {failingCommand?: string, failingRun?: string}}} input
 */
export function admissionPriority({
  title,
  body,
  labels,
  files,
  evidence = {},
}) {
  if (
    !isRepairPr({ title, body, labels }) ||
    !evidence.failingCommand ||
    !(
      evidence.failingRun ||
      /```text\n[^]*?\bFAIL\b[^]*?```/.test(section(body, 'Red-before-green'))
    )
  )
    return 'default';
  const correctness = new Set([
    'auth-identity',
    'billing-money',
    'proxy-middleware',
    'ci-workflows',
    'agent-control-plane',
  ]);
  const risk = classifyCiRisk(
    files.map(file => file.filename),
    loadCiHarnessManifest()
  );
  return risk.matchedRules.some(rule => correctness.has(rule.id))
    ? 'repair'
    : 'default';
}

/**
 * Callers can decline the repair reserve; this option cannot raise priority.
 * @param {Parameters<typeof admissionPriority>[0] & {noRepairReserve?: boolean}} input
 */
export function publicationPriority({ noRepairReserve = false, ...input }) {
  const automaticPriority = admissionPriority(input);
  return {
    automaticPriority,
    priority: noRepairReserve === true ? 'default' : automaticPriority,
  };
}

/** Existing best-effort publication receipts; quota accounting stays in the shared client. */
export function recordPublication(row) {
  try {
    const dir = path.join(homedir(), '.local/state/jovie-lanes');
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      path.join(dir, 'pr-open.jsonl'),
      `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`
    );
  } catch {
    /* metric write is best effort */
  }
}

/** @type {(cwd: string, args: string[], options?: object) => {status: number|null, stdout: string, stderr: string, error?: Error}} */
const runGithubDirect = (
  cwd,
  args,
  { once = false, priority = 'default', ...opts } = {}
) =>
  spawnSync(
    'node',
    [
      path.join(cwd, 'packages/api-client/cli.ts'),
      'gh',
      '--priority',
      priority,
      ...(once ? ['--once'] : []),
      '--',
      ...args,
    ],
    { cwd, encoding: 'utf8', ...opts }
  );

/**
 * The shared GitHub CLI runner. A pull-request subcommand that GitHub refuses because GraphQL is
 * unavailable in this session runs its REST plan instead (gh-pr-rest.mjs); every
 * other result is returned unchanged.
 * @type {(cwd: string, args: string[], options?: object) => {status: number|null, stdout: string, stderr: string, error?: Error}}
 */
export const runGithub = withRestFallback(runGithubDirect, {
  readFile: file => readFileSync(file, 'utf8'),
});

/** Publish only the intended branch and prove the exact remote head before PR creation. */
export function publishHead(git, a) {
  const branchResult = git(['branch', '--show-current']);
  const branch = branchResult.stdout.trim();
  const local = git(['rev-parse', 'HEAD']);
  const expectedHead = local.stdout.trim();
  if (
    branchResult.status !== 0 ||
    !branch ||
    local.status !== 0 ||
    !/^[0-9a-f]{40}$/.test(expectedHead) ||
    (a.expectedHead && expectedHead !== a.expectedHead)
  )
    throw new Error(
      'publication-head: cannot resolve the intended branch and commit'
    );
  if (!a.noPush) {
    const refspec = a.expectedHead
      ? `${a.expectedHead}:refs/heads/${branch}`
      : 'HEAD';
    const push = git(['push', '-u', 'origin', refspec], {
      stdio: 'inherit',
    });
    if (push.status !== 0) return { status: push.status ?? 1 };
  }
  // A narrow origin.fetch may not map this branch to @{upstream}: prove the
  // remote head and name it; never re-push or bypass publication gates.
  const remoteRef = `refs/heads/${branch}`;
  const published = git(
    ['ls-remote', '--exit-code', '--heads', 'origin', remoteRef],
    { timeout: 30_000 }
  );
  if (published.status !== 0)
    throw new Error(`publication-head: remote head unavailable for ${branch}`);
  const refs = published.stdout
    .trim()
    .split(/\r?\n/)
    .map(line => line.trim().split(/\s+/));
  if (
    refs.length !== 1 ||
    refs[0][0] !== expectedHead ||
    refs[0][1] !== remoteRef
  )
    throw new Error(
      `publication-head: remote head does not match the intended commit for ${branch}`
    );
  return { branch };
}

/** Preserve the explicit draft holds recognized by the green-source controller. */
export function keepPublicationDraft({ body, branch, title, labels }) {
  return (
    hasParkMarker(body) ||
    hasGreenSourceHold(labels) ||
    hasControlledProofMarker({ branch, title, labels })
  );
}

/**
 * gh on these machines is logged in only to GH_HOST. A github.com link makes
 * gh use that host and 401. Callers pass this number, never the link.
 * @param {string} link last line printed by pull-request creation
 */
export function pullNumberFromCreatedLink(link) {
  const number = String(link ?? '')
    .trim()
    .match(/\/pull\/([1-9]\d*)\s*$/)?.[1];
  if (!number)
    throw new Error(
      'publication: created PR link has no pull number; refusing to pass it to gh'
    );
  return number;
}

/** Mark a draft ready before requesting native squash auto-merge. */
export function armShipping(
  github,
  a,
  target,
  log,
  repository = 'JovieInc/Jovie'
) {
  const steps = [];
  if (a.draft)
    log(
      '--draft is not a hold: this PR ships on its own once it is green. Pass --park to keep it a draft.'
    );
  if (a.ready) steps.push(['pr', 'ready', target]);
  if (a.autoMerge) steps.push(['pr', 'merge', target, '--auto', '--squash']);
  for (const step of steps) {
    const r = github(a.repo, [...step, '--repo', repository]);
    if (r.status !== 0) {
      log(
        `FAIL  ${step[1]}: ${(r.stderr || r.stdout || 'request failed').toString().trim()}`
      );
      return 1;
    }
    log(`armed ${step[1]} for ${target}`);
  }
  return 0;
}

const HOLD_STATE_QUERY =
  'query($number:Int!){repository(owner:"JovieInc",name:"Jovie"){pullRequest(number:$number){isDraft isInMergeQueue autoMergeRequest{enabledAt}}}}';

/**
 * Make a park a complete hold: disarm native auto-merge, then return the PR to
 * draft. A queued PR is left alone, because a draft conversion dequeues it.
 */
export function holdParked(github, a, log, repository = 'JovieInc/Jovie') {
  const target = String(a.number);
  const run = args => {
    const r = github(a.repo, args);
    if (r.status !== 0)
      throw new Error(
        `park: the marker is written but the hold is incomplete: ${(r.stderr || r.stdout || 'request failed').toString().trim()}`
      );
    return r.stdout;
  };
  const steps = [];
  for (;;) {
    const pr = JSON.parse(
      run([
        'api',
        'graphql',
        '-f',
        `query=${HOLD_STATE_QUERY}`,
        '-F',
        `number=${target}`,
      ])
    ).data?.repository?.pullRequest;
    if (!pr) throw new Error(`park: unable to read the state of #${target}`);
    if (pr.isInMergeQueue) {
      log(
        `warn  #${target} is already in the merge queue. Parking does not remove it, so it can still merge. The queue, draft state and auto-merge were left alone.`
      );
      return 0;
    }
    const [name, step] = pr.autoMergeRequest
      ? ['auto-merge disarmed', ['merge', target, '--disable-auto']]
      : !pr.isDraft
        ? ['returned to draft', ['ready', target, '--undo']]
        : [];
    if (!step) break;
    if (steps.includes(name))
      throw new Error(`park: #${target} did not stay held after: ${name}`);
    run(['pr', ...step, '--repo', repository]);
    steps.push(name);
  }
  log(
    `parked #${target}: ${steps.join(', ') || 'already a draft with auto-merge off'}`
  );
  return 0;
}

const CONVERSION_QUERY =
  'query($number:Int!){repository(owner:"JovieInc",name:"Jovie"){pullRequest(number:$number){isDraft headRefOid headRefName timelineItems(last:1,itemTypes:[CONVERT_TO_DRAFT_EVENT]){nodes{... on ConvertToDraftEvent{createdAt}}}}}}';

/**
 * True when a draft conversion, such as the one `--park` makes, is newer than the last
 * push. The green-source controller holds such a draft until a push or a ready, whatever
 * its body says, so `--on-green` has to mark it ready itself.
 */
export function heldByConversion(
  github,
  a,
  log,
  repository = 'JovieInc/Jovie'
) {
  const read = args => {
    const r = github(a.repo, ['api', ...args]);
    if (r.status !== 0)
      throw new Error(
        `on-green: the body is saved but the draft state is unreadable: ${(r.stderr || r.stdout || 'request failed').toString().trim()}`
      );
    return JSON.parse(r.stdout);
  };
  const pr = read([
    'graphql',
    '-f',
    `query=${CONVERSION_QUERY}`,
    '-F',
    `number=${a.number}`,
  ]).data?.repository?.pullRequest;
  const parkedAt = pr?.timelineItems.nodes[0]?.createdAt;
  if (!pr?.isDraft || !parkedAt) return false;
  const held = withVerifiedDraftPush({
    state: {
      head: pr.headRefOid,
      branch: pr.headRefName,
      parkedAt,
      parkedDraft: true,
    },
    suites: read([
      `repos/${repository}/commits/${pr.headRefOid}/check-suites?per_page=100`,
    ]),
    repository,
    prNumber: Number(a.number),
  }).parkedDraft;
  if (held)
    log(
      `#${a.number} was converted to a draft after its last push, which green checks never release. Marking it ready.`
    );
  return held;
}

/** Over the open-PR limit: open as a draft that ships on green, or refuse (JOV-17728). */
export function waitsForLane(options, log) {
  log(
    options.waitForLane
      ? 'Opening as a draft: the green-source controller readies it once it is green and its lane has room. To hold it instead, use --park.'
      : 'If only the limit holds this PR, rerun with --wait-for-lane. Do not use --park: that needs a reason of its own.'
  );
  return options.waitForLane === true;
}
