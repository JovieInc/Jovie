/**
 * Pre-enroll merge confidence for Green Enroll (JOV-16988).
 *
 * Blocks automatic enqueue when main has moved under the PR base or when a
 * source PR parity twin for a closed MQ gap is red/in-flight.
 */
const SHA = /^[0-9a-f]{40}$/;

/** Latest check-run name per closed MQ parity twin watched at enqueue. */
export const MQ_PARITY_ENROLL_CHECK_NAMES = Object.freeze([
  'Storybook Surface Matrix (PR parity)',
]);

/**
 * @param {readonly { name?: string, status?: string, conclusion?: string | null, completedAt?: string | null }[]} checkRuns
 * @param {string} name
 */
function latestNamedRun(checkRuns, name) {
  const matches = checkRuns.filter(run => run.name === name);
  if (!matches.length) return null;
  return matches.reduce((latest, run) => {
    const at = Date.parse(run.completedAt ?? '') || 0;
    const latestAt = Date.parse(latest.completedAt ?? '') || 0;
    return at >= latestAt ? run : latest;
  });
}

/**
 * @param {{
 *   baseRefOid?: string,
 *   currentMainSha?: string,
 *   checkRuns?: readonly { name?: string, status?: string, conclusion?: string | null, completedAt?: string | null }[],
 * }} input
 * @returns {{ ok: true, reason: string } | { ok: false, reason: string }}
 */
export function evaluateMergeEnrollConfidence(input) {
  const baseRefOid = input.baseRefOid ?? '';
  const currentMainSha = input.currentMainSha ?? '';
  if (!SHA.test(baseRefOid) || !SHA.test(currentMainSha)) {
    return { ok: false, reason: 'merge-confidence-unreadable' };
  }
  if (baseRefOid !== currentMainSha) {
    return {
      ok: false,
      reason: `main-drift:base=${baseRefOid.slice(0, 7)} main=${currentMainSha.slice(0, 7)}`,
    };
  }
  for (const name of MQ_PARITY_ENROLL_CHECK_NAMES) {
    const run = latestNamedRun(input.checkRuns ?? [], name);
    if (!run) continue;
    const status = String(run.status ?? '').toLowerCase();
    const conclusion = String(run.conclusion ?? '').toLowerCase();
    if (status !== 'completed') {
      return { ok: false, reason: `mq-parity-pending:${name}` };
    }
    if (
      conclusion !== 'success' &&
      conclusion !== 'neutral' &&
      conclusion !== 'skipped'
    ) {
      return { ok: false, reason: `mq-parity-failed:${name}` };
    }
  }
  return { ok: true, reason: 'fresh' };
}
