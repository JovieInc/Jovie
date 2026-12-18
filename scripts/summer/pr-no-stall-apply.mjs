/**
 * Deterministic reclaim actions for Summer PR no-stall (no LLM).
 */

import { spawnSync } from 'node:child_process';

import {
  applyProdBlockingGitOps,
  dispatchGreenEnrollJump,
  dispatchProdBlockingHandoffWorkflow,
  isPermissionDenied,
} from '../lib/prod-blocking-shipping-handoff.mjs';
import { isSafeBranchName } from './pr-no-stall-safety.mjs';

export const GREEN_ENROLL_WORKFLOW = 'merge-queue-green-enroll.yml';
export const AUTO_READY_GREEN_WORKFLOW = 'auto-ready-agent-drafts.yml';
export const APPLY_CLASSES = new Set([
  'prod-blocking-restack',
  'admission-deadlock',
  'ready-unenrolled',
  'draft-green-stale',
]);

/**
 * @typedef {(command: string, args: string[], options?: object) => {status: number|null, stdout?: string, stderr?: string}} RunSync
 */

/**
 * @param {RunSync} run
 * @param {string[]} gitArgs
 */
function git(run, gitArgs) {
  return run('git', gitArgs, { encoding: 'utf8', env: process.env });
}

/**
 * @param {{ number: number, branch: string }} target
 * @param {{ run?: RunSync, repo?: string }} [deps]
 */
export function emptyHeadBump(target, deps = {}) {
  const run = deps.run ?? spawnSync;
  const repo = deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const branch = target.branch;
  if (!isSafeBranchName(branch)) {
    return { ok: false, reason: 'refused-unsafe-or-protected-ref', branch };
  }
  const local = `tmp-summer-no-stall-${target.number}`;
  const message = [
    `chore(ci): Summer no-stall head bump (#${target.number})`,
    '',
    'Reclaim admission-deadlock: new head so queue-breaker can release lane-fix-red and green-enroll can reconsider.',
  ].join('\n');

  const steps = [
    ['fetch', 'origin', branch],
    ['checkout', '-B', local, `origin/${branch}`],
    ['commit', '--allow-empty', '-m', message],
    ['push', 'origin', `HEAD:refs/heads/${branch}`],
  ];
  for (const args of steps) {
    const done = git(run, args);
    if (done.status !== 0) {
      return {
        ok: false,
        reason: (done.stderr || done.stdout || 'git-failed').slice(0, 400),
        branch,
        number: target.number,
      };
    }
  }
  return { ok: true, number: target.number, branch, repo };
}

function dispatchWorkflow(run, workflowFile, fields, deps = {}) {
  const repo = deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const done = run(
    'gh',
    ['workflow', 'run', workflowFile, '-R', repo, '--ref', 'main', ...fields],
    { encoding: 'utf8', env: process.env }
  );
  return {
    ok: done.status === 0,
    reason:
      done.status === 0
        ? 'dispatched'
        : (done.stderr || done.stdout || 'gh-failed').slice(0, 400),
  };
}

/** @param {RunSync} run @param {number} prNumber @param {{ repo?: string }} [deps] */
export function dispatchGreenEnroll(run, prNumber, deps = {}) {
  if (!Number.isFinite(prNumber) || prNumber <= 0) {
    return {
      ok: false,
      kind: 'green-enroll',
      number: prNumber,
      reason: 'bad-pr-number',
    };
  }
  const result = dispatchWorkflow(
    run,
    GREEN_ENROLL_WORKFLOW,
    ['-f', `pr_number=${prNumber}`],
    deps
  );
  return {
    ...result,
    kind: 'green-enroll',
    number: prNumber,
    repo: deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie',
  };
}

/** @param {RunSync} run @param {number} prNumber @param {string} headSha @param {{ repo?: string }} [deps] */
export function dispatchAutoReadyGreenDraft(run, prNumber, headSha, deps = {}) {
  const sha = String(headSha ?? '').toLowerCase();
  if (
    !Number.isFinite(prNumber) ||
    prNumber <= 0 ||
    !/^[0-9a-f]{40}$/.test(sha)
  ) {
    return {
      ok: false,
      kind: 'auto-ready-green',
      number: prNumber,
      reason: 'bad-pr-number-or-head',
    };
  }
  const result = dispatchWorkflow(
    run,
    AUTO_READY_GREEN_WORKFLOW,
    ['-f', `pr_number=${prNumber}`, '-f', `head_sha=${sha}`],
    deps
  );
  return {
    ...result,
    kind: 'auto-ready-green',
    number: prNumber,
    headSha: sha,
    repo: deps.repo ?? process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie',
  };
}

/** @typedef {{ class: string, number?: number, branch?: string, headSha?: string }} ApplyActionableRowInput */

/**
 * @param {ApplyActionableRowInput} row
 * @param {RunSync} run
 */
export function applyActionableRow(row, run) {
  if (
    row.class === 'prod-blocking-restack' &&
    Number.isFinite(row.number) &&
    row.number > 0
  ) {
    const repo = process.env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
    const ghArgs = args => {
      const done = run('gh', [...args, '-R', repo], {
        encoding: 'utf8',
        env: process.env,
      });
      return {
        ok: done.status === 0,
        stderr: done.stderr ?? '',
        stdout: done.stdout ?? '',
      };
    };
    const ops = applyProdBlockingGitOps(ghArgs, {
      repo,
      prNumber: row.number,
      addCompounding: true,
    });
    if (!ops.ok && isPermissionDenied(ops)) {
      const handoff = dispatchProdBlockingHandoffWorkflow(run, row.number, {
        repo,
      });
      return {
        ok: handoff.ok,
        kind: 'prod-blocking-handoff',
        number: row.number,
        reason: handoff.ok
          ? 'github-403-handoff-dispatched'
          : `github-403-handoff-failed:${handoff.reason}`,
      };
    }
    if (!ops.ok) {
      return {
        ok: false,
        kind: 'prod-blocking-restack',
        number: row.number,
        reason: String(
          ops.stderr || ops.step || ops.reason || 'git-ops-failed'
        ).slice(0, 400),
      };
    }
    const enroll = dispatchGreenEnrollJump(run, row.number, { repo });
    if (!enroll.ok && isPermissionDenied(enroll)) {
      const handoff = dispatchProdBlockingHandoffWorkflow(run, row.number, {
        repo,
      });
      return {
        ok: handoff.ok,
        kind: 'prod-blocking-handoff',
        number: row.number,
        reason: handoff.ok
          ? 'enroll-403-handoff-dispatched'
          : `enroll-403-handoff-failed:${handoff.reason}`,
      };
    }
    return {
      ok: enroll.ok,
      kind: 'prod-blocking-restack',
      number: row.number,
      mainMerged: true,
      enrollDispatched: enroll.ok,
      reason: enroll.ok
        ? 'released-holds-updated-branch-jump-enroll-dispatched'
        : enroll.reason,
    };
  }
  if (
    row.class === 'admission-deadlock' &&
    row.branch &&
    isSafeBranchName(row.branch)
  ) {
    return {
      ...emptyHeadBump(
        { number: /** @type {number} */ (row.number), branch: row.branch },
        { run }
      ),
      kind: 'empty-head-bump',
    };
  }
  if (row.class === 'ready-unenrolled') {
    return dispatchGreenEnroll(run, /** @type {number} */ (row.number));
  }
  if (row.class === 'draft-green-stale') {
    return dispatchAutoReadyGreenDraft(
      run,
      /** @type {number} */ (row.number),
      row.headSha
    );
  }
  return { ok: false, kind: 'skipped', number: row.number, reason: row.class };
}
