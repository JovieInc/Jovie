// Stuck-head dwell anchor (JOV-17305). On 2026-12-22 #29411's merge group went
// red at 18:56:23Z but the UNMERGEABLE dwell only started at the ejector's next
// clock sighting, so the dequeue waited for a later tick while ten groups
// stacked on the red head. The head entry's own group failure now starts the
// dwell too; the earlier of the two wins. Every other safeguard is unchanged.

/**
 * When the head entry's own merge group failed: its latest `PR Ready` check on
 * the entry's group commit concluded red after the entry was enqueued.
 * @param {Array<{id:number, name:string, conclusion:string|null, completed_at?:string|null}>|null|undefined} checkRuns
 * @param {{enqueuedAt:string}} head
 * @param {number} now
 * @returns {string|null} ISO instant
 */
export function groupFailureSince(checkRuns, head, now) {
  const latest = (checkRuns ?? [])
    .filter(c => String(c?.name ?? '').replace(/^CI \/ /, '') === 'PR Ready')
    .sort((a, b) => b.id - a.id)[0];
  if (!latest || !['failure', 'timed_out'].includes(latest.conclusion ?? ''))
    return null;
  const at = Date.parse(latest.completed_at ?? '');
  if (!(at >= Date.parse(head.enqueuedAt)) || at > now) return null;
  return new Date(at).toISOString();
}

/** Earliest of several ISO instants; null when none parse. */
export function earliestSince(...values) {
  const times = values.map(v => Date.parse(v ?? '')).filter(Number.isFinite);
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}

/**
 * `detectStuckHead` firstSeen map for the head: the earlier of the first
 * sighting comment and the head group's red PR Ready. A failed read falls back
 * to the sighting alone.
 * @param {(path: string, priority?: string) => Promise<any>} api
 * @param {string} repo
 * @param {{number:number, sha?:string|null, enqueuedAt:string}} head
 * @param {number} now
 * @param {string|null|undefined} since first-sighting comment instant
 */
export async function dwellStart(api, repo, head, now, since) {
  let failed = null;
  if (head.sha) {
    try {
      const out = await api(
        `repos/${repo}/commits/${head.sha}/check-runs?check_name=${encodeURIComponent('PR Ready')}&per_page=20`,
        'poll'
      );
      failed = groupFailureSince(out?.check_runs, head, now);
    } catch (error) {
      console.error(
        `::warning::group-failure-read-failed: ${String(error?.message ?? error).slice(0, 200)}`
      );
    }
  }
  const anchor = earliestSince(since, failed);
  return anchor ? { [head.number]: anchor } : {};
}
