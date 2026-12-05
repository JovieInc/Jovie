/**
 * The one percentile helper for company metrics (canon/metrics.json
 * `percentile`). Nearest-rank: the value at 1-indexed rank ceil(p/100 * n) of
 * the sorted sample. It always returns an observed value, never an
 * interpolated one, and it is the method most existing callers already use
 * (scripts/lib/ci-duration-ratchet.mjs computePercentile, ci-rounds-report,
 * api-quota-report, apps/web/lib/ovie/certifications/metrics-math.ts).
 *
 * New code imports this instead of writing a local helper;
 * scripts/metric-owners-guard.mjs fails a new local percentile helper. The
 * existing helpers move here in the paydown (JOV-16611).
 */

/**
 * Nearest-rank percentile of a numeric sample.
 *
 * @param {Iterable<number>} values  sample; non-finite entries are ignored
 * @param {number} p                 percentile in [0, 100]; 0 is the minimum
 * @returns {number | null}          null when no finite value is present
 */
export function percentile(values, p) {
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100)
    throw new RangeError(`percentile: p must be in [0, 100], got ${p}`);
  const sorted = [...(values ?? [])]
    .filter(v => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

/** p50/p95/n of a sample with the canonical method. */
export function summarize(values) {
  const finite = [...(values ?? [])].filter(
    v => typeof v === 'number' && Number.isFinite(v)
  );
  return {
    n: finite.length,
    p50: percentile(finite, 50),
    p95: percentile(finite, 95),
  };
}
