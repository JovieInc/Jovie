/** Strict git ref segment allowlist — no shell metacharacters. */
export const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

export const STOP_LABELS = new Set([
  'hold',
  'gated',
  'incident',
  'needs-outside-review',
  'big-pr',
  'queue-poison',
  'queue-deferred',
]);

/**
 * @param {string | null | undefined} branch
 */
export function isSafeBranchName(branch) {
  const value = String(branch ?? '');
  return (
    value.length > 0 &&
    value.length <= 255 &&
    SAFE_BRANCH_RE.test(value) &&
    value !== 'main' &&
    !value.startsWith('gh-readonly-queue/')
  );
}
