// How long main's queue-proof read may wait out a GitHub REST rate limit.
// The Actions GITHUB_TOKEN lasts the hosted job (max 6 hours), not the
// one-hour lifetime of a separately minted App installation token. A primary
// installation window resets within 60 minutes. Waiting that reset and
// retrying still authenticates, and the retry is what proves PR Ready.
// Five extra minutes cover the +1s slack and clock skew. gh-api-hold.sh
// uses the same 65-minute cap.
export const PRIMARY_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const MAX_REST_HOLD_MS = PRIMARY_RATE_LIMIT_WINDOW_MS + 5 * 60 * 1000;
// Seventy-five minutes covers the full window plus checkout and the retry.
export const PROVENANCE_JOB_TIMEOUT_MINUTES = 75;
export const PROVENANCE_JOB_MARGIN_MS = 5 * 60 * 1000;
export const DEFAULT_REST_BUDGET_MS = MAX_REST_HOLD_MS;

/**
 * A rate-limit response whose reset does not fit the hold. This is not proof
 * and not a successful empty body.
 */
export class GitHubRestBudgetExhausted extends Error {
  /**
   * @param {string} path
   * @param {number} status
   * @param {number | null} [retryAtMs]
   */
  constructor(path, status, retryAtMs = null) {
    super(
      `GitHub API ${path} returned HTTP ${status}: outside the rate-limit budget`
    );
    this.name = 'GitHubRestBudgetExhausted';
    this.path = path;
    this.status = status;
    this.retryAtMs = retryAtMs;
  }
}

/**
 * Wait budget for one provenance pass. The smaller of the requested budget,
 * the installation-token margin, and the job timeout minus teardown margin.
 * @param {number} [requestedMs]
 * @param {{ jobTimeoutMs?: number }} [options]
 */
export function restHoldBudgetMs(
  requestedMs = DEFAULT_REST_BUDGET_MS,
  { jobTimeoutMs = PROVENANCE_JOB_TIMEOUT_MINUTES * 60 * 1000 } = {}
) {
  const requested = Number.isFinite(requestedMs)
    ? requestedMs
    : DEFAULT_REST_BUDGET_MS;
  const jobCap = Math.max(0, jobTimeoutMs - PROVENANCE_JOB_MARGIN_MS);
  return Math.max(0, Math.min(requested, MAX_REST_HOLD_MS, jobCap));
}

function headerNumber(headers, name) {
  if (!headers) return null;
  const value =
    typeof headers.get === 'function' ? headers.get(name) : headers[name];
  return value != null && /^[0-9]+$/.test(String(value).trim())
    ? Number(value)
    : null;
}

/**
 * Hold a remaining REST read until x-ratelimit-reset (or retry-after) when
 * that instant is inside the budget. Anything else fails closed. A rate-limit
 * response never becomes a successful empty body.
 * @param {{
 *   status?: number,
 *   headers?: { get?: (name: string) => string | null },
 *   bodyText?: string,
 *   nowMs: number,
 *   deadlineMs: number,
 * }} input
 * @returns {{ action: 'wait' | 'fail', waitMs?: number, reason?: string, retryAtMs?: number }}
 */
export function planGitHubRestHold({
  status = 0,
  headers = null,
  bodyText = '',
  nowMs,
  deadlineMs,
}) {
  const remaining = headerNumber(headers, 'x-ratelimit-remaining');
  const reset = headerNumber(headers, 'x-ratelimit-reset');
  const retryAfter = headerNumber(headers, 'retry-after');
  const text = String(bodyText ?? '');
  const rateLimited =
    remaining === 0 ||
    status === 429 ||
    /\bAPI rate limit (?:already )?exceeded\b/i.test(text) ||
    /\bsecondary rate limit\b/i.test(text);
  if (!rateLimited) return { action: 'fail' };
  const bounds = [];
  if (reset !== null) bounds.push(reset * 1000);
  if (retryAfter !== null) bounds.push(nowMs + retryAfter * 1000);
  if (bounds.length === 0) {
    return { action: 'fail', reason: 'missing x-ratelimit-reset' };
  }
  const retryAtMs = Math.max(nowMs, ...bounds) + 1000;
  if (retryAtMs > deadlineMs) {
    return {
      action: 'fail',
      reason: 'outside the rate-limit budget',
      retryAtMs,
    };
  }
  return { action: 'wait', waitMs: Math.max(0, retryAtMs - nowMs) };
}
