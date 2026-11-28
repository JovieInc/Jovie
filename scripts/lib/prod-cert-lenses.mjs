/**
 * Two lenses on every golden-path step (Tim, Nov 28). "Does it work" is
 * deterministic and gates certification and the exit code. "Does it look
 * good" (the pen.* checks against the locked Pen frames) never blocks a green
 * ship; it rides on the receipt as `looks` and is followed up at once by a
 * design-fix issue (fileDesignFixIssues in scripts/prod-cert.mjs).
 */
export const LOOKS_CHECK_PREFIX = 'pen.';

export function isLooksCheck(check) {
  return String(check?.id ?? '').startsWith(LOOKS_CHECK_PREFIX);
}

export function statusFromChecks(checks) {
  if (checks.some(c => c.status === 'failed')) return 'failed';
  if (checks.length === 0 || checks.some(c => c.status === 'blocked')) {
    return 'blocked';
  }
  return 'passed';
}

/** Split a surface's checks into the works lens and the looks lens. */
export function splitLooks(checks) {
  return {
    works: checks.filter(c => !isLooksCheck(c)),
    looks: checks.filter(isLooksCheck),
  };
}

/**
 * The receipt's non-blocking looks mark, or null when no Pen check ran. The
 * ledger rejects a passed receipt that carries a failed check, so Pen checks
 * live here and never in `checks`.
 */
export function looksMark(looks) {
  if (looks.length === 0) return null;
  return {
    status: statusFromChecks(looks),
    checks: looks.map(c => ({
      ...c,
      summary: String(c.summary).slice(0, 1_500),
    })),
  };
}
