import {
  closeLinearIssueByFingerprint,
  resolveLinearIssueByFingerprint,
} from './lib/linear-issue-intake.mjs';

/**
 * @typedef {Object} AdvisoryCloseResult
 * @property {boolean} ok
 * @property {string} [action]
 * @property {string} [reason]
 */
/**
 * @param {Object} input
 * @param {Array<{fingerprint: string, fixedAt?: string, deployedAt?: string}>} input.closes
 * @param {Array<unknown>} input.candidates
 * @param {string} [input.runId]
 * @param {string} [input.comment]
 * @param {(group: {fingerprint: string, fixedAt?: string, deployedAt?: string}) => string} [input.commentFor]
 * @param {(input: {fingerprint: string, runId?: string, comment?: string}) => Promise<AdvisoryCloseResult>} [input.close]
 */
export async function runAdvisoryCloses({
  closes,
  candidates,
  runId,
  comment,
  commentFor = null,
  close = closeLinearIssueByFingerprint,
}) {
  /** @type {Array<AdvisoryCloseResult & {fingerprint: string, op: string}>} */
  const actions = [];
  const skipped = [];
  let rateLimited = false;
  let failed = false;
  for (const g of closes) {
    const candidate = resolveLinearIssueByFingerprint(
      candidates,
      g.fingerprint
    );
    const settled =
      candidate &&
      (candidate.state?.type === 'completed' ||
        candidate.state?.type === 'canceled');
    if (!candidate || settled) {
      skipped.push({
        fingerprint: g.fingerprint,
        op: 'close',
        ok: true,
        action: candidate
          ? candidate.state?.type === 'canceled'
            ? 'already_canceled'
            : 'already_closed'
          : 'none',
      });
      continue;
    }
    if (rateLimited) {
      actions.push({
        fingerprint: g.fingerprint,
        op: 'close',
        ok: false,
        action: 'deferred_rate_limited',
      });
      continue;
    }
    const r = await close({
      fingerprint: g.fingerprint,
      runId,
      comment: commentFor ? commentFor(g) : comment,
    });
    const action = {
      fingerprint: g.fingerprint,
      op: 'close',
      ok: r.ok,
      action: r.action,
    };
    if (!r.ok) action.reason = r.reason;
    actions.push(action);
    if (!r.ok) {
      if (r.reason === 'linear_rate_limited') rateLimited = true;
      failed = true;
    }
  }
  return { actions, skipped, ok: !failed };
}
