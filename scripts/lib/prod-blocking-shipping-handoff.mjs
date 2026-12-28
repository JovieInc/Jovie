/**
 * Prod-blocking P0 shipping: Jovie Bot token paths for label/write + hosted
 * jump enroll when cloud-worker tokens return 403 (JOV-17156).
 */

/** @typedef {(command: string, args: string[], options?: object) => {status: number|null, stdout?: string, stderr?: string}} RunSync */

import { COMPOUNDING_LABEL } from './compounding-queue-jump.mjs';

export const PROD_BLOCKING_LABEL = 'prod-blocking';
export const HANDOFF_WORKFLOW = 'prod-blocking-shipping-handoff.yml';
export const GREEN_ENROLL_WORKFLOW = 'merge-queue-green-enroll.yml';

/**
 * Only these need main merged in. A new head starts every check over, so a
 * green pull request keeps its head and the merge queue tests it with main.
 */
const STALE_STATES = new Set(['behind', 'blocked', 'dirty']);

export function permissionDeniedText(text) {
  const body = String(text ?? '');
  return /\b403\b|forbidden|resource not accessible/i.test(body);
}

/**
 * @param {{ ok: boolean, stderr?: string, stdout?: string }} result
 */
export function isPermissionDenied(result) {
  return (
    !result?.ok &&
    (permissionDeniedText(result.stderr) || permissionDeniedText(result.stdout))
  );
}

/**
 * @param {(args: string[]) => { ok: boolean, stderr?: string, stdout?: string }} ghArgs
 * @param {{ repo: string, prNumber: number, addCompounding?: boolean }} input
 */
export function applyProdBlockingGitOps(
  ghArgs,
  { repo, prNumber, addCompounding = true }
) {
  const base = `repos/${repo}`;
  let needsUpdate = false;
  const steps = [
    ['api', '-X', 'DELETE', `${base}/issues/${prNumber}/labels/lane-fix-red`],
    [
      'api',
      '-X',
      'DELETE',
      `${base}/issues/${prNumber}/labels/lane-fix-conflict`,
    ],
  ];
  if (addCompounding) {
    steps.push([
      'api',
      '-X',
      'POST',
      `${base}/issues/${prNumber}/labels`,
      '-f',
      `labels[]=${COMPOUNDING_LABEL}`,
    ]);
  }
  const update = [
    'api',
    '-X',
    'PUT',
    `${base}/pulls/${prNumber}/update-branch`,
  ];
  const read = ['api', `${base}/pulls/${prNumber}`, '--jq', '.mergeable_state'];
  for (const args of [...steps, read, update]) {
    if (args === update && !needsUpdate) break;
    const result = ghArgs(args);
    if (
      !result.ok &&
      args[1] === 'DELETE' &&
      /not found|404/i.test(String(result.stderr ?? ''))
    ) {
      continue;
    }
    if (args === read) {
      needsUpdate = STALE_STATES.has(String(result.stdout ?? '').trim());
    }
    if (!result.ok) {
      return {
        ok: false,
        step: args.join(' '),
        stderr: result.stderr ?? '',
        stdout: result.stdout ?? '',
      };
    }
  }
  return {
    ok: true,
    step: '',
    stderr: '',
    stdout: '',
    reason: 'prod-blocking-git-ops-ok',
  };
}

/**
 * @param {RunSync} run
 * @param {number} prNumber
 * @param {{ repo?: string }} [deps]
 */
export function dispatchGreenEnrollJump(run, prNumber, deps = {}) {
  const repo = deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const done = run(
    'gh',
    [
      'workflow',
      'run',
      GREEN_ENROLL_WORKFLOW,
      '-R',
      repo,
      '--ref',
      'main',
      '-f',
      `pr_number=${prNumber}`,
      '-f',
      'compounding_jump=true',
    ],
    { encoding: 'utf8', env: process.env }
  );
  return {
    ok: done.status === 0,
    kind: 'green-enroll-jump',
    number: prNumber,
    reason:
      done.status === 0
        ? 'dispatched'
        : String(done.stderr || done.stdout || 'dispatch-failed').slice(0, 400),
  };
}

/**
 * Hosted handoff: only needs `actions:write` on the caller token (workers).
 *
 * @param {RunSync} run
 * @param {number} prNumber
 * @param {{ repo?: string }} [deps]
 */
export function dispatchProdBlockingHandoffWorkflow(run, prNumber, deps = {}) {
  const repo = deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const done = run(
    'gh',
    [
      'workflow',
      'run',
      HANDOFF_WORKFLOW,
      '-R',
      repo,
      '--ref',
      'main',
      '-f',
      `pr_number=${prNumber}`,
    ],
    { encoding: 'utf8', env: process.env }
  );
  return {
    ok: done.status === 0,
    kind: 'prod-blocking-handoff-dispatch',
    number: prNumber,
    reason:
      done.status === 0
        ? 'handoff-dispatched'
        : String(done.stderr || done.stdout || 'handoff-failed').slice(0, 400),
  };
}
