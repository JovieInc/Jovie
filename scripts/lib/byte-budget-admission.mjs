// Admission hold for a combined-tree byte-budget rejection.
//
// PR Size Guard's budget step fails the merge group and GitHub removes the
// head with failed_checks, but that step is not a failure hold (only the
// workflow-load step is). Green enroll then treats the removal as automatic
// and re-admits the same head, which fails the next group the same way.
//
// This decision is recomputed on each enroll sweep. No label and no status:
// the head stays out only while a fresh projection of current main plus that
// head still exceeds the budget and the PR does not shrink the tree. A fit,
// a shrink, or an unreadable measurement keeps today's re-enroll. Timeouts,
// infrastructure failures, base-branch failures, and the workflow-load hold
// never reach this function's block path.
import { execFileSync } from 'node:child_process';
import { parseTrackedRegularTree } from './merge-group-member-policy.mjs';
import { mergedTreeSha, parseGitLsTree } from './projected-tree-budget.mjs';
import { HYGIENE_LIMITS } from './repo-hygiene-limits.mjs';

export const BYTE_BUDGET_STEP =
  'Enforce combined-tree payload and member size policy';
export const PR_SIZE_GUARD_WORKFLOW = Object.freeze({
  file: 'pr-size-guard.yml',
  path: '.github/workflows/pr-size-guard.yml',
  id: 299199506,
});

const SHA = /^[0-9a-f]{40}$/;
const QUEUE_BRANCH =
  /^gh-readonly-queue\/main\/pr-([1-9][0-9]*)-([0-9a-f]{40})$/;
const FETCH_TIMEOUT_MS = 15_000;
const TREE_TIMEOUT_MS = 20_000;

export function parseQueueBranch(value) {
  const match = QUEUE_BRANCH.exec(String(value ?? ''));
  return match ? { prNumber: Number(match[1]), baseSha: match[2] } : null;
}

/** Latest completed size-guard merge group for this PR in the removal window. */
export function byteBudgetRunForRemoval({ runs, prNumber, since, removedAt }) {
  const from = Date.parse(since);
  const to = Date.parse(removedAt);
  if (!Array.isArray(runs) || !Number.isFinite(to)) return null;
  return (
    runs
      .filter(run => {
        const created = Date.parse(run?.created_at);
        const sameWorkflow =
          run?.path === PR_SIZE_GUARD_WORKFLOW.path ||
          run?.workflow_id === PR_SIZE_GUARD_WORKFLOW.id;
        return (
          sameWorkflow &&
          run.event === 'merge_group' &&
          run.status === 'completed' &&
          parseQueueBranch(run.head_branch)?.prNumber === prNumber &&
          Number.isFinite(created) &&
          (!Number.isFinite(from) || created >= from) &&
          created <= to
        );
      })
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ??
    null
  );
}

export function failedStepNames(jobs) {
  return (Array.isArray(jobs) ? jobs : []).flatMap(job =>
    Array.isArray(job?.steps)
      ? job.steps
          .filter(step => step?.conclusion === 'failure')
          .map(step => step.name)
      : []
  );
}

export function isByteBudgetRejection(failedSteps) {
  return Array.isArray(failedSteps) && failedSteps.includes(BYTE_BUDGET_STEP);
}

/**
 * @param {{ readable?: boolean, reason?: string, bytes?: number, delta?: number, maxTrackedBytes?: number }} projection
 */
export function decideByteBudgetAdmission(projection) {
  if (!projection || projection.readable === false) {
    return {
      action: 'allow',
      reason: `size-unreadable:${safeToken(projection?.reason || 'unknown')}`,
    };
  }
  const { bytes, delta, maxTrackedBytes } = projection;
  if (
    !Number.isSafeInteger(bytes) ||
    !Number.isSafeInteger(delta) ||
    !Number.isSafeInteger(maxTrackedBytes) ||
    maxTrackedBytes < 1
  ) {
    return { action: 'allow', reason: 'size-unreadable:malformed-measurement' };
  }
  // A shrink is what ends a full-tree outage. Never hold it, even if the
  // merged tree is still over the cap.
  if (delta < 0)
    return { action: 'allow', reason: 'shrinks-tree', bytes, delta };
  if (bytes <= maxTrackedBytes)
    return { action: 'allow', reason: 'fits', bytes, delta };
  return {
    action: 'block',
    reason: 'combined-tree-budget',
    bytes,
    delta,
    maxTrackedBytes,
  };
}

/**
 * Veto an automatic failed_checks re-enroll when this head was rejected for
 * the byte budget and a fresh projection still does not fit. Every unreadable
 * read allows, so a failed fetch cannot stall the queue.
 */
export async function holdFailedChecksReenroll(input, io) {
  if (String(input?.removalReason || '').toLowerCase() !== 'failed_checks') {
    return { action: 'allow', reason: 'not-a-failed-checks-removal' };
  }
  let steps;
  try {
    const run = byteBudgetRunForRemoval({
      runs: await io.listSizeGuardRuns(),
      prNumber: input.prNumber,
      since: input.since,
      removedAt: input.removedAt,
    });
    if (!run || run.conclusion !== 'failure') {
      return { action: 'allow', reason: 'not-a-byte-budget-rejection' };
    }
    steps = failedStepNames(await io.listJobs(run.id));
  } catch {
    return { action: 'allow', reason: 'size-unreadable:runs-unavailable' };
  }
  if (!isByteBudgetRejection(steps)) {
    return { action: 'allow', reason: 'not-a-byte-budget-rejection' };
  }
  let projection;
  try {
    projection = await io.measure({
      baseSha: input.baseSha,
      headSha: input.headSha,
    });
  } catch {
    return { action: 'allow', reason: 'size-unreadable:measure-failed' };
  }
  return decideByteBudgetAdmission(projection);
}

export function projectionFromListing({
  basePayload,
  mergedListing,
  mergedTreeSha: treeSha,
  sizeBySha,
  maxTrackedBytes = HYGIENE_LIMITS.maxTrackedBytes,
}) {
  if (!basePayload || basePayload.truncated !== false) {
    return { readable: false, reason: 'tree-truncated' };
  }
  let base;
  try {
    base = parseTrackedRegularTree(basePayload);
  } catch {
    return { readable: false, reason: 'base-tree-unreadable' };
  }
  const sizes = sizeBySha instanceof Map ? sizeBySha : new Map();
  const filled = (Array.isArray(mergedListing) ? mergedListing : []).map(
    entry => {
      if (Number.isSafeInteger(entry?.size)) return entry;
      const size = sizes.get(entry?.sha);
      return size === undefined ? entry : { ...entry, size };
    }
  );
  try {
    const merged = parseTrackedRegularTree({
      sha: treeSha,
      tree: filled,
      truncated: false,
    });
    return {
      readable: true,
      bytes: merged.bytes,
      baseBytes: base.bytes,
      delta: merged.bytes - base.bytes,
      maxTrackedBytes,
    };
  } catch {
    return { readable: false, reason: 'missing-blob-size' };
  }
}

function safeToken(value) {
  return String(value)
    .replace(/authorization[^\s]*/gi, 'redacted')
    .replace(/x-access-token:\S+/gi, 'redacted')
    .replace(/[\r\n]/g, ' ')
    .slice(0, 80);
}

function gitIn(cwd, execFile) {
  return args =>
    execFile('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: FETCH_TIMEOUT_MS,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_NO_LAZY_FETCH: '1',
      },
    });
}

/**
 * @typedef {(
 *   file: string,
 *   args: readonly string[],
 *   options?: object,
 * ) => string} GitText
 */

/**
 * Fetch the commits merge-tree needs. Never returns a message that can carry the token.
 * @param {{
 *   cwd: string,
 *   token: string,
 *   shas: readonly string[],
 *   execFile?: GitText,
 *   timeoutMs?: number,
 * }} input
 */
export function fetchCommitObjects({
  cwd,
  token,
  shas,
  execFile = execFileSync,
  timeoutMs = FETCH_TIMEOUT_MS,
}) {
  if (!cwd || !token) return { ok: false, reason: 'fetch-unavailable' };
  if (!Array.isArray(shas) || shas.some(sha => !SHA.test(sha))) {
    return { ok: false, reason: 'sha-invalid' };
  }
  try {
    execFile(
      'git',
      [
        '-C',
        cwd,
        '-c',
        `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
        'fetch',
        '--no-tags',
        '--filter=blob:none',
        '--no-recurse-submodules',
        'origin',
        ...shas,
      ],
      {
        timeout: timeoutMs,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      }
    );
    return { ok: true };
  } catch (error) {
    const timedOut =
      error?.killed === true ||
      error?.code === 'ETIMEDOUT' ||
      error?.signal === 'SIGTERM';
    return { ok: false, reason: timedOut ? 'fetch-timeout' : 'fetch-failed' };
  }
}

function indexBlobSizes(payload) {
  const sizes = new Map();
  for (const entry of payload?.tree ?? []) {
    if (entry?.type === 'blob' && Number.isSafeInteger(entry.size)) {
      sizes.set(entry.sha, entry.size);
    }
  }
  return sizes;
}

function githubRequest(ms = TREE_TIMEOUT_MS) {
  return { signal: AbortSignal.timeout(ms) };
}

async function readTree(github, owner, repo, commitSha) {
  const request = githubRequest();
  const commit = await github.rest.git.getCommit({
    owner,
    repo,
    commit_sha: commitSha,
    request,
  });
  const treeSha = commit.data?.tree?.sha;
  if (!SHA.test(String(treeSha ?? '')) || commit.data?.sha !== commitSha) {
    return { ok: false, reason: 'commit-unreadable' };
  }
  const tree = await github.rest.git.getTree({
    owner,
    repo,
    tree_sha: treeSha,
    recursive: '1',
    request,
  });
  if (tree.data?.truncated !== false || tree.data?.sha !== treeSha) {
    return { ok: false, reason: 'tree-truncated' };
  }
  return { ok: true, payload: tree.data, sizes: indexBlobSizes(tree.data) };
}

function withDeadline(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Project current main plus the PR head. A failed fetch, truncated tree, or
 * missing blob size is unreadable — the caller must not treat that as over budget.
 * @param {{
 *   github: object,
 *   owner: string,
 *   repo: string,
 *   cwd: string,
 *   token: string,
 *   baseSha: string,
 *   headSha: string,
 *   execFile?: GitText,
 *   maxTrackedBytes?: number,
 * }} input
 */
export async function measureAdmission({
  github,
  owner,
  repo,
  cwd,
  token,
  baseSha,
  headSha,
  execFile = execFileSync,
  maxTrackedBytes = HYGIENE_LIMITS.maxTrackedBytes,
}) {
  if (!SHA.test(String(baseSha ?? '')) || !SHA.test(String(headSha ?? ''))) {
    return { readable: false, reason: 'sha-invalid' };
  }
  let mergeBaseSha;
  try {
    const compared = await withDeadline(
      github.rest.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${baseSha}...${headSha}`,
        per_page: 1,
        request: githubRequest(),
      }),
      TREE_TIMEOUT_MS
    );
    mergeBaseSha = String(compared.data?.merge_base_commit?.sha ?? '');
  } catch {
    return { readable: false, reason: 'merge-base-unreadable' };
  }
  if (!SHA.test(mergeBaseSha)) {
    return { readable: false, reason: 'merge-base-unreadable' };
  }
  const fetched = fetchCommitObjects({
    cwd,
    token,
    shas: [baseSha, headSha, mergeBaseSha],
    execFile,
  });
  if (!fetched.ok) return { readable: false, reason: fetched.reason };
  const git = gitIn(cwd, execFile);
  let treeSha;
  let listing;
  try {
    treeSha = mergedTreeSha({ baseSha, git, headSha, mergeBaseSha });
    if (treeSha === null) return { readable: false, reason: 'merge-conflict' };
    listing = parseGitLsTree(
      git(['ls-tree', '-r', '-t', '-z', treeSha]),
      treeSha
    ).tree;
  } catch {
    return { readable: false, reason: 'measure-failed' };
  }
  let basePayload;
  const sizeBySha = new Map();
  try {
    const base = await readTree(github, owner, repo, baseSha);
    if (!base.ok) return { readable: false, reason: base.reason };
    basePayload = base.payload;
    for (const [sha, size] of base.sizes) sizeBySha.set(sha, size);
    const head = await readTree(github, owner, repo, headSha);
    if (!head.ok) return { readable: false, reason: head.reason };
    for (const [sha, size] of head.sizes) sizeBySha.set(sha, size);
  } catch {
    return { readable: false, reason: 'tree-unreadable' };
  }
  return projectionFromListing({
    basePayload,
    mergedListing: listing,
    mergedTreeSha: treeSha,
    sizeBySha,
    maxTrackedBytes,
  });
}

/** Enroll-job reads. Actions evidence uses the job token; git fetch uses the app token. */
export function enrollByteBudgetIo({
  github,
  reader = github,
  owner,
  repo,
  cwd,
  token,
  since,
  removedAt,
  execFile,
  maxTrackedBytes,
}) {
  return {
    listSizeGuardRuns: async () =>
      (
        await reader.rest.actions.listWorkflowRuns({
          owner,
          repo,
          workflow_id: PR_SIZE_GUARD_WORKFLOW.file,
          event: 'merge_group',
          per_page: 100,
          created: Number.isFinite(Date.parse(since))
            ? `${since}..${removedAt}`
            : `<=${removedAt}`,
        })
      ).data.workflow_runs,
    listJobs: async runId =>
      (
        await reader.rest.actions.listJobsForWorkflowRun({
          owner,
          repo,
          run_id: runId,
          filter: 'latest',
          per_page: 100,
        })
      ).data.jobs,
    measure: ({ baseSha, headSha }) =>
      measureAdmission({
        github,
        owner,
        repo,
        cwd,
        token,
        baseSha,
        headSha,
        execFile,
        maxTrackedBytes,
      }),
  };
}
