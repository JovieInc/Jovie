// Shared publication transport and qualified repair priority, owned by pr-open.
// api-budget: github-user-core 300/hr - existing on-demand publication/read calls, at most 30 per update
// api-budget: github-user-graphql 100/hr - existing on-demand publication metadata, at most 10 per update
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { section } from '../pr-fleet-rules.mjs';
import { hasGreenSourceHold } from './auto-ready-green-drafts.mjs';
import {
  hasControlledProofMarker,
  hasParkMarker,
} from './auto-ready-provenance.mjs';
import { classifyCiRisk, loadCiHarnessManifest } from './ci-harness.mjs';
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
export const runGithub = (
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

/** One call plus at most two retries. JOV-17881. */
const ARM_SHIPPING_AUTH_RETRIES = 2;

/** 5s before the first retry, 15s before the second. JOV-17881. */
const ARM_SHIPPING_AUTH_RETRY_WAITS_MS = [5_000, 15_000];

const defaultShippingSleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

function shippingFailureText(result) {
  return (result?.stderr || result?.stdout || 'request failed').toString();
}

/**
 * Only the exact missing-auth 401. Bad credentials, 403, 429, exit 75,
 * and a refused merge fail closed. The cause of that 401 is unknown.
 */
function isTransientPublicationAuth(result) {
  if (!result || result.status === 0 || result.status === 75) return false;
  const text = shippingFailureText(result);
  if (
    text.includes('Bad credentials') ||
    /\b403\b/.test(text) ||
    /\b429\b/.test(text) ||
    /not mergeable|refused to merge|merge refused/i.test(text)
  )
    return false;
  return (
    text.includes('401 Unauthorized') &&
    text.includes('Requires authentication')
  );
}

function finishShippingLine(step, target, repository) {
  const command =
    step === 'merge'
      ? `pr merge ${target} --auto --squash --repo ${repository}`
      : `pr ready ${target} --repo ${repository}`;
  return `PR is open at ${target}. Finish it with gh ${command}`;
}

/**
 * Mark a draft ready before requesting native squash auto-merge.
 * @param {(ms: number) => void | Promise<void>} [sleep]
 */
export async function armShipping(
  github,
  a,
  target,
  log,
  repository = 'JovieInc/Jovie',
  sleep = defaultShippingSleep
) {
  const steps = [];
  if (a.ready) steps.push(['pr', 'ready', target]);
  if (a.autoMerge) steps.push(['pr', 'merge', target, '--auto', '--squash']);
  for (const step of steps) {
    let result;
    let attempt = 0;
    for (;;) {
      result = github(a.repo, [...step, '--repo', repository]);
      attempt += 1;
      if (result.status === 0) break;
      log(`FAIL  ${step[1]}: ${shippingFailureText(result).trim()}`);
      if (
        !isTransientPublicationAuth(result) ||
        attempt > ARM_SHIPPING_AUTH_RETRIES
      ) {
        if (isTransientPublicationAuth(result))
          log(finishShippingLine(step[1], target, repository));
        return 1;
      }
      const waitMs = ARM_SHIPPING_AUTH_RETRY_WAITS_MS[attempt - 1];
      log(`waiting ${waitMs / 1000}s before retrying ${step[1]}`);
      await sleep(waitMs);
    }
    log(`armed ${step[1]} for ${target}`);
  }
  return 0;
}

/** Over the open-PR limit: open as a draft that ships on green, or refuse (JOV-17728). */
export function waitsForLane(options, log) {
  log(
    options.waitForLane
      ? 'Opening as a draft: the green-source controller readies it once it is green and its lane has room.'
      : 'If only the limit holds this PR, rerun with --wait-for-lane. Do not use --park: nothing releases a park.'
  );
  return options.waitForLane === true;
}
