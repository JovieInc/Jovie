/**
 * Open-PR listing for the Summer no-stall sweep.
 *
 * Read bounded pages before classifying. GitHub gateway retries repeat only
 * the failed page and share the run's request budget with per-PR rollup reads.
 */

import { STOP_LABELS } from './pr-no-stall-safety.mjs';

/** @typedef {(args: string[]) => any} GhJson */

export const MAX_GITHUB_READS = 8;
export const MAX_ROLLUP_READS = 6;
export const MERGEABLE_PROBE_BATCH_SIZE = 15;
export const MAX_MERGEABLE_PROBE_READS = 2;
export const GH_TRANSIENT_MAX_ATTEMPTS = 3;
export const GH_TRANSIENT_BASE_DELAY_MS = 1500;

const LIST_PAGE_SIZE = 50;
// Keep bulk open-PR pages free of computed git-mergeability fields (`mergeable`,
// `mergeStateStatus`) and `statusCheckRollup`: asking GitHub GraphQL to compute
// mergeability across 50 PRs in one call blows past the 10s gateway timeout
// after main advances (runs 52673255245, 52641672737, 52631231840, 52631148380).
// Candidates hydrate mergeability in bounded alias probes when they outnumber
// the per-PR rollup cap, and hydrate full rollups in their per-PR view call.
const OPEN_PULLS_QUERY = `query($owner: String!, $repo: String!, $first: Int!, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, first: $first, after: $cursor, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number title body isDraft headRefName headRefOid updatedAt url isCrossRepository
        labels(first: 50) { nodes { name } pageInfo { hasNextPage } }
        autoMergeRequest { enabledAt }
        headRepository { nameWithOwner }
      }
    }
  }
}`;

export class IncompleteOpenPrInventoryError extends Error {
  /**
   * @param {string} reason
   * @param {number} pagesRead
   * @param {string} [httpStatus]
   * @param {string} [errorDetail]
   */
  constructor(reason, pagesRead, httpStatus, errorDetail) {
    super(
      `open PR inventory incomplete: ${reason} after ${pagesRead} complete pages`
    );
    this.reason = reason;
    this.pagesRead = pagesRead;
    this.httpStatus = httpStatus;
    this.errorDetail = errorDetail;
    this.githubReads = 0;
  }
}

/**
 * @param {IncompleteOpenPrInventoryError} error
 * @param {{ json: boolean, schema: string, nowMs?: number }} opts
 */
export function reportIncompleteOpenPrInventory(
  error,
  { json, schema, nowMs }
) {
  if (json) {
    const inventory = {
      status: 'incomplete',
      reason: error.reason,
      pagesRead: error.pagesRead,
      githubReads: error.githubReads,
      httpStatus: error.httpStatus,
      ...(error.errorDetail ? { errorDetail: error.errorDetail } : {}),
    };
    const receipt = {
      schema,
      observedAt: new Date(nowMs ?? Date.now()).toISOString(),
      inventory,
      openCount: null,
      applied: [],
    };
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
  } else {
    process.stderr.write(`${error.message}\n`);
  }
  return 1;
}

const TRANSIENT_GH_ERROR_RE =
  /\bHTTP 50[0234]\b|\b50[0234]\s+(?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)|Something went wrong while executing your query|This may be the result of a timeout|couldn't respond to your request in time|i\/o timeout|TLS handshake timeout|Client\.Timeout exceeded|context deadline exceeded|unexpected EOF|connection reset by peer|connection refused|broken pipe|\bE(?:TIMEDOUT|CONNRESET)\b/i;

/**
 * @param {string} output
 */
export function isTransientGhError(output) {
  return TRANSIENT_GH_ERROR_RE.test(String(output ?? ''));
}

function defaultSleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Run `gh ...` and parse JSON, retrying bounded transient 5xx/timeout/transport
 * GraphQL failures (JOV-15006) without retrying 4xx or rate-limit errors.
 * @param {string[]} args
 * @param {{ run: (cmd: string, args: string[], opts?: object) => { status: number | null, stdout?: string, stderr?: string, error?: Error }, maxAttempts?: number, baseDelayMs?: number, sleep?: (ms: number) => void }} opts
 */
export function runGhJsonWithRetry(args, opts) {
  const maxAttempts = Math.max(
    1,
    Math.min(5, opts.maxAttempts ?? GH_TRANSIENT_MAX_ATTEMPTS)
  );
  const baseDelayMs = opts.baseDelayMs ?? GH_TRANSIENT_BASE_DELAY_MS;
  const sleep = opts.sleep ?? defaultSleepSync;
  for (let attempt = 1; ; attempt += 1) {
    const done = opts.run('gh', args, {
      encoding: 'utf8',
      env: process.env,
    });
    if (done.status === 0) {
      return JSON.parse(done.stdout || '[]');
    }
    const detail = done.stderr || done.stdout || done.error?.message || '';
    if (attempt >= maxAttempts || !isTransientGhError(detail)) {
      const cmdSummary = args.slice(0, 2).join(' ');
      throw new Error(`gh ${cmdSummary} failed: ${detail.slice(0, 400)}`);
    }
    sleep(baseDelayMs * 2 ** (attempt - 1));
  }
}

/**
 * @param {unknown} labels
 */
function normalizedLabels(labels) {
  if (!Array.isArray(labels)) return [];
  return labels
    .map(label =>
      String(typeof label === 'string' ? label : (label?.name ?? ''))
        .trim()
        .toLowerCase()
    )
    .filter(Boolean);
}

/**
 * Only ready, same-repo, non-held PRs that can match a per-PR reclaim class
 * (`prod-blocking-restack`, `admission-deadlock`, `ready-unenrolled`) receive
 * a per-PR view lookup for `statusCheckRollup`, `mergeable`, and
 * `mergeStateStatus`.
 * @param {{ isDraft?: boolean, mergeable?: string | null, isCrossRepository?: boolean, updatedAt?: string, labels?: unknown, autoMergeRequest?: unknown }} pr
 * @param {{ idleHours?: number, nowMs?: number }} [opts]
 */
export function needsRollup(pr, opts = {}) {
  if (pr.isDraft === true || pr.isCrossRepository === true) return false;
  if (String(pr.mergeable ?? '').toUpperCase() === 'CONFLICTING') return false;
  const labels = normalizedLabels(pr.labels);
  if (labels.some(name => STOP_LABELS.has(name))) return false;
  const red = labels.includes('lane-fix-red');
  if (red && labels.includes('prod-blocking')) return true;
  if (!red && pr.autoMergeRequest) return false;
  const idleMs = (opts.idleHours ?? 0) * 3_600_000;
  const updated = Date.parse(String(pr.updatedAt ?? ''));
  return (
    !Number.isFinite(updated) || (opts.nowMs ?? Date.now()) - updated >= idleMs
  );
}

/**
 * @param {unknown} error
 */
function formatPageReadDetail(error) {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const compact = raw.replace(/\s+/g, ' ').trim();
  return compact ? compact.slice(0, 200) : undefined;
}

/**
 * @param {GhJson} ghJson
 * @param {{ repository?: string, remainingReads?: () => number }} opts
 */
function readOpenPrPages(ghJson, opts) {
  const [owner, repo, extra] = (
    opts.repository ??
    process.env.GH_REPO ??
    process.env.GITHUB_REPOSITORY ??
    'JovieInc/Jovie'
  ).split('/');
  if (!owner || !repo || extra !== undefined) {
    throw new IncompleteOpenPrInventoryError('invalid-repository', 0);
  }
  const prs = [];
  const numbers = new Set();
  const cursors = new Set();
  let expectedCount;
  let cursor;
  let pagesRead = 0;
  while (pagesRead < MAX_GITHUB_READS && (opts.remainingReads?.() ?? 1) > 0) {
    const args = [
      'api',
      'graphql',
      '-f',
      `query=${OPEN_PULLS_QUERY}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `repo=${repo}`,
      '-F',
      `first=${LIST_PAGE_SIZE}`,
    ];
    if (cursor) args.push('-f', `cursor=${cursor}`);
    let result;
    try {
      result = ghJson(args);
    } catch (error) {
      const httpStatus = /\bHTTP (\d{3})\b/.exec(String(error))?.[1];
      throw new IncompleteOpenPrInventoryError(
        'page-read-failed',
        pagesRead,
        httpStatus,
        formatPageReadDetail(error)
      );
    }
    const page = result?.data?.repository?.pullRequests;
    const next = page?.pageInfo?.endCursor;
    const hasNext = page?.pageInfo?.hasNextPage;
    if (
      result?.errors?.length ||
      !Array.isArray(page?.nodes) ||
      !Number.isSafeInteger(page.totalCount) ||
      page.totalCount < 0 ||
      (expectedCount !== undefined && page.totalCount !== expectedCount) ||
      typeof hasNext !== 'boolean' ||
      (hasNext &&
        (typeof next !== 'string' ||
          !next ||
          cursors.has(next) ||
          !page.nodes.length))
    ) {
      throw new IncompleteOpenPrInventoryError('invalid-page', pagesRead);
    }
    expectedCount = page.totalCount;
    for (const pr of page.nodes) {
      const labels = pr?.labels?.nodes;
      if (
        !Number.isSafeInteger(pr?.number) ||
        pr.number < 1 ||
        numbers.has(pr.number) ||
        !Array.isArray(labels) ||
        labels.some(label => typeof label?.name !== 'string') ||
        pr.labels.pageInfo?.hasNextPage !== false
      ) {
        throw new IncompleteOpenPrInventoryError('invalid-page', pagesRead);
      }
      numbers.add(pr.number);
      prs.push({ ...pr, labels });
    }
    pagesRead += 1;
    if (!hasNext) {
      if (prs.length !== expectedCount) {
        throw new IncompleteOpenPrInventoryError('invalid-page', pagesRead);
      }
      return { prs, pagesRead, owner, repo };
    }
    cursors.add(next);
    cursor = next;
  }
  throw new IncompleteOpenPrInventoryError('read-budget-exhausted', pagesRead);
}

/**
 * Probe `mergeable` for unprobed candidates in small GraphQL alias batches so
 * conflicting or `UNKNOWN` PRs never starve mergeable candidates out of the
 * per-PR rollup view budget. Failures stay isolated and fall back to per-PR
 * view lookups within the remaining read budget.
 * @param {GhJson} ghJson
 * @param {{
 *   owner: string,
 *   repo: string,
 *   candidates: any[],
 *   budgetRemaining: () => number,
 *   onRead: () => void,
 * }} opts
 */
function probeCandidateMergeability(
  ghJson,
  { owner, repo, candidates, budgetRemaining, onRead }
) {
  const unprobed = candidates.filter(
    pr =>
      pr.mergeable == null && Number.isSafeInteger(pr.number) && pr.number > 0
  );
  if (!unprobed.length) return;
  const initialRollupCap = Math.min(
    MAX_ROLLUP_READS,
    Math.max(0, budgetRemaining())
  );
  if (candidates.length <= initialRollupCap) return;

  let probes = 0;
  for (
    let offset = 0;
    offset < unprobed.length &&
    probes < MAX_MERGEABLE_PROBE_READS &&
    budgetRemaining() >= 2;
    offset += MERGEABLE_PROBE_BATCH_SIZE
  ) {
    const batch = unprobed.slice(offset, offset + MERGEABLE_PROBE_BATCH_SIZE);
    const aliases = batch
      .map(
        pr => `pr_${pr.number}: pullRequest(number: ${pr.number}) { mergeable }`
      )
      .join('\n    ');
    const query = `query($owner: String!, $repo: String!) {\n  repository(owner: $owner, name: $repo) {\n    ${aliases}\n  }\n}`;
    probes += 1;
    onRead();
    try {
      const result = ghJson([
        'api',
        'graphql',
        '-f',
        `query=${query}`,
        '-f',
        `owner=${owner}`,
        '-f',
        `repo=${repo}`,
      ]);
      const repository = result?.data?.repository;
      if (repository && typeof repository === 'object') {
        for (const pr of batch) {
          const value = repository[`pr_${pr.number}`]?.mergeable;
          if (typeof value === 'string' && value) pr.mergeable = value;
        }
      }
    } catch {
      break;
    }
    const confirmedMergeable = candidates.filter(
      pr => String(pr.mergeable ?? '').toUpperCase() === 'MERGEABLE'
    ).length;
    const remainingRollupCap = Math.min(
      MAX_ROLLUP_READS,
      Math.max(0, budgetRemaining())
    );
    if (confirmedMergeable >= remainingRollupCap) break;
  }
}

/**
 * @param {GhJson} ghJson the caller's gh wrapper (pr-no-stall.mjs owns the subprocess)
 * @param {{ idleHours?: number, nowMs?: number, repository?: string, remainingReads?: () => number }} [opts]
 * @returns {{ prs: any[], pagesRead: number, rollupErrors: number, rollupSkipped: number }}
 */
export function listOpenPrs(ghJson, opts = {}) {
  const { prs, pagesRead, owner, repo } = readOpenPrPages(ghJson, opts);
  // lane-fix-red heads are the deadlock candidates, so they read first, oldest first.
  const red = pr =>
    (pr.labels ?? []).some(l => (l?.name ?? l) === 'lane-fix-red');
  const prodBlockingRed = pr =>
    red(pr) &&
    (pr.labels ?? []).some(
      l => String(l?.name ?? l).toLowerCase() === 'prod-blocking'
    );
  const candidates = prs
    .filter(pr => needsRollup(pr, opts))
    .sort(
      (a, b) =>
        Number(prodBlockingRed(b)) - Number(prodBlockingRed(a)) ||
        Number(red(b)) - Number(red(a)) ||
        String(a.updatedAt ?? '').localeCompare(String(b.updatedAt ?? ''))
    );

  let probeReads = 0;
  const budgetRemaining = () =>
    Math.min(
      MAX_GITHUB_READS - pagesRead - probeReads,
      opts.remainingReads?.() ?? MAX_GITHUB_READS
    );
  probeCandidateMergeability(ghJson, {
    owner,
    repo,
    candidates,
    budgetRemaining,
    onRead: () => {
      probeReads += 1;
    },
  });

  const isMergeable = pr =>
    String(pr.mergeable ?? '').toUpperCase() === 'MERGEABLE';
  const rollupCandidates = candidates
    .filter(pr => String(pr.mergeable ?? '').toUpperCase() !== 'CONFLICTING')
    .sort(
      (a, b) =>
        Number(isMergeable(b)) - Number(isMergeable(a)) ||
        Number(prodBlockingRed(b)) - Number(prodBlockingRed(a)) ||
        Number(red(b)) - Number(red(a)) ||
        String(a.updatedAt ?? '').localeCompare(String(b.updatedAt ?? ''))
    );

  let rollupErrors = 0;
  let rollupReads = 0;
  const maxRollups = Math.min(MAX_ROLLUP_READS, Math.max(0, budgetRemaining()));
  for (const pr of rollupCandidates.slice(0, maxRollups)) {
    if (opts.remainingReads?.() === 0) break;
    rollupReads += 1;
    try {
      const view = ghJson([
        'pr',
        'view',
        String(pr.number),
        '--json',
        'statusCheckRollup,mergeable,mergeStateStatus',
      ]);
      pr.statusCheckRollup = view.statusCheckRollup;
      if (view.mergeable !== undefined) pr.mergeable = view.mergeable;
      if (view.mergeStateStatus !== undefined)
        pr.mergeStateStatus = view.mergeStateStatus;
    } catch {
      rollupErrors += 1;
    }
  }
  return {
    prs,
    pagesRead,
    rollupErrors,
    rollupSkipped: rollupCandidates.length - rollupReads,
  };
}

/**
 * @param {Parameters<typeof runGhJsonWithRetry>[1]['run']} run
 * @param {{ idleHours?: number, nowMs?: number, sleep?: (ms: number) => void }} opts
 */
export function readOpenPrInventory(run, { idleHours, nowMs, sleep }) {
  let githubReads = 0;
  const remainingReads = () => MAX_GITHUB_READS - githubReads;
  try {
    const listed = listOpenPrs(
      args =>
        runGhJsonWithRetry(args, {
          maxAttempts: Math.min(GH_TRANSIENT_MAX_ATTEMPTS, remainingReads()),
          sleep,
          run: (command, argv, options) => {
            githubReads += 1;
            return run(command, argv, options);
          },
        }),
      { idleHours, nowMs, remainingReads }
    );
    return { ...listed, githubReads };
  } catch (error) {
    if (error instanceof IncompleteOpenPrInventoryError) {
      error.githubReads = githubReads;
    }
    throw error;
  }
}
