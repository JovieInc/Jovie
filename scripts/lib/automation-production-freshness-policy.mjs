/** Production freshness policy helpers extracted for size-500 budget (JOV-17156). */

export function mainRefFailureIsTransient(failure) {
  const reason = failure?.reason ?? '';
  return (
    reason === 'main-ref-transient' ||
    /^main-ref-http-5/.test(reason) ||
    ['main-ref-transport', 'main-ref-timeout', 'main-ref-budget'].includes(
      reason
    )
  );
}

export function deferMainRefFailure(failure) {
  return mainRefFailureIsTransient(failure)
    ? { ok: false, deferred: true, reason: 'main-ref-transient' }
    : failure;
}

/** @param {Record<string, unknown>} receipt */
export function applyMaxUnshippedCommitsPolicy(proof, receipt, nowMs) {
  const maxCommits = Number(receipt.maxUnshippedCommits);
  if (!proof?.ok || !Number.isFinite(maxCommits) || maxCommits <= 0)
    return proof;
  if (proof.reason === 'production-current') return proof;
  const match = String(proof.reason ?? '').match(/^(\d+)-commits-unshipped$/);
  const ahead = match ? Number(match[1]) : 0;
  if (ahead <= maxCommits) {
    return {
      ok: true,
      lastProofAt: new Date(nowMs).toISOString(),
      reason: proof.reason,
    };
  }
  return { ...proof, detailOnStale: true };
}
