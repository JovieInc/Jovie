// Victim rearm has no Octokit. It measures with gh and git, then applies the
// same fit-or-shrink decision as enroll. A failed read keeps today's rearm.
import { execFileSync } from 'node:child_process';
import {
  decideByteBudgetAdmission,
  fetchCommitObjects,
  projectionFromListing,
} from './byte-budget-admission.mjs';
import { mergedTreeSha, parseGitLsTree } from './projected-tree-budget.mjs';
import { HYGIENE_LIMITS } from './repo-hygiene-limits.mjs';

const SHA = /^[0-9a-f]{40}$/;
const TIMEOUT_MS = 20_000;
export const COMBINED_TREE_BUDGET_MESSAGE =
  /bytes of tracked regular files exceeds the \d+-byte combined-tree budget/;

function ghOut(execFile, args) {
  return String(
    execFile('gh', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: TIMEOUT_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
  ).trim();
}

function gitText(cwd, execFile, args) {
  return String(
    execFile('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: TIMEOUT_MS,
    })
  );
}

function blobSizes(payload) {
  const sizes = new Map();
  for (const entry of payload?.tree ?? []) {
    if (entry?.type === 'blob' && Number.isSafeInteger(entry.size)) {
      sizes.set(entry.sha, entry.size);
    }
  }
  return sizes;
}

/** Sync projection. A failed read is unreadable, never over budget. */
export function measureWithGh({
  repository,
  cwd,
  token,
  headSha,
  execFile = execFileSync,
  maxTrackedBytes = HYGIENE_LIMITS.maxTrackedBytes,
}) {
  if (!repository || !cwd || !SHA.test(String(headSha ?? ''))) {
    return { readable: false, reason: 'sha-invalid' };
  }
  let baseSha;
  let mergeBaseSha;
  try {
    baseSha = gitText(cwd, execFile, ['rev-parse', 'HEAD']).trim();
    mergeBaseSha = ghOut(execFile, [
      'api',
      `repos/${repository}/compare/${baseSha}...${headSha}`,
      '--jq',
      '.merge_base_commit.sha',
    ]);
  } catch {
    return { readable: false, reason: 'merge-base-unreadable' };
  }
  if (!SHA.test(baseSha) || !SHA.test(mergeBaseSha)) {
    return { readable: false, reason: 'merge-base-unreadable' };
  }
  const fetched = fetchCommitObjects({
    cwd,
    token,
    shas: [baseSha, headSha, mergeBaseSha],
    execFile,
  });
  if (!fetched.ok) return { readable: false, reason: fetched.reason };
  let treeSha;
  let listing;
  try {
    const git = args => gitText(cwd, execFile, args);
    treeSha = mergedTreeSha({ baseSha, git, headSha, mergeBaseSha });
    if (treeSha === null) return { readable: false, reason: 'merge-conflict' };
    listing = parseGitLsTree(
      git(['ls-tree', '-r', '-t', '-l', '-z', treeSha]),
      treeSha
    ).tree;
  } catch {
    return { readable: false, reason: 'measure-failed' };
  }
  try {
    const sizeBySha = new Map();
    let basePayload;
    for (const sha of [baseSha, headSha]) {
      const commit = JSON.parse(
        ghOut(execFile, [
          'api',
          `repos/${repository}/commits/${sha}`,
          '--jq',
          '{sha:.sha, tree:.commit.tree.sha}',
        ])
      );
      const payload = JSON.parse(
        ghOut(execFile, [
          'api',
          `repos/${repository}/git/trees/${commit.tree}?recursive=1`,
        ])
      );
      if (sha === baseSha) basePayload = payload;
      for (const [blob, size] of blobSizes(payload)) sizeBySha.set(blob, size);
    }
    return projectionFromListing({
      basePayload,
      mergedListing: listing,
      mergedTreeSha: treeSha,
      sizeBySha,
      maxTrackedBytes,
    });
  } catch {
    return { readable: false, reason: 'tree-unreadable' };
  }
}

/**
 * Skip a rearm only when this group failed the combined-tree budget and a
 * fresh projection is still over without shrinking the tree. Other failures,
 * a fit, a shrink, or an unreadable size keep today's rearm.
 */
export function suppressByteBudgetRearms(decisions, io) {
  if (
    !Array.isArray(decisions) ||
    decisions.every(item => item.action !== 'rearm')
  ) {
    return decisions;
  }
  let budgetFailure = false;
  try {
    budgetFailure = io.isBudgetFailure() === true;
  } catch {
    return decisions;
  }
  if (!budgetFailure) return decisions;
  return decisions.map(decision => {
    if (decision.action !== 'rearm') return decision;
    let verdict;
    try {
      verdict = decideByteBudgetAdmission(io.measure(decision));
    } catch {
      verdict = { action: 'allow', reason: 'size-unreadable:measure-failed' };
    }
    if (verdict.action === 'block') {
      return { ...decision, action: 'skip', reason: 'combined-tree-budget' };
    }
    if (String(verdict.reason).startsWith('size-unreadable')) {
      console.warn(
        `#${decision.prNumber} combined-tree size not measured (${verdict.reason}); keeping today's rearm`
      );
    }
    return decision;
  });
}

export function rearmBudgetIo({
  repository,
  runId,
  cwd,
  token,
  execFile = execFileSync,
}) {
  return {
    isBudgetFailure() {
      const jobs = JSON.parse(
        ghOut(execFile, [
          'api',
          `repos/${repository}/actions/runs/${runId}/jobs`,
          '--jq',
          '[.jobs[] | {conclusion, check_run_url}]',
        ])
      );
      for (const job of Array.isArray(jobs) ? jobs : []) {
        if (job?.conclusion !== 'failure') continue;
        const checkRunId = String(job.check_run_url ?? '').match(/(\d+)$/)?.[1];
        if (!checkRunId) continue;
        const messages = JSON.parse(
          ghOut(execFile, [
            'api',
            `repos/${repository}/check-runs/${checkRunId}/annotations`,
            '--jq',
            '[.[].message]',
          ])
        );
        if (
          (Array.isArray(messages) ? messages : []).some(message =>
            COMBINED_TREE_BUDGET_MESSAGE.test(String(message ?? ''))
          )
        ) {
          return true;
        }
      }
      return false;
    },
    measure: decision =>
      measureWithGh({
        repository,
        cwd,
        token,
        headSha: decision.headSha,
        execFile,
      }),
  };
}
