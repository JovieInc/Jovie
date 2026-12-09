/** Max age before shipping SLO / stage snapshots are treated as stale (matches collector). */
export const SHIPPING_SLO_MAX_AGE_MS = 36 * 3_600_000;

export const MEASUREMENT_UNTRUSTWORTHY_COVERAGE =
  'Measurement stale or collector failed — fix snapshot before trusting reds';

export function snapshotAgeMs(
  at: string | null | undefined,
  nowMs = Date.now()
): number | null {
  const parsed = at ? Date.parse(at) : Number.NaN;
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, nowMs - parsed);
}

export function isSnapshotStale(
  at: string | null | undefined,
  nowMs = Date.now(),
  maxAgeMs = SHIPPING_SLO_MAX_AGE_MS
): boolean {
  const age = snapshotAgeMs(at, nowMs);
  return age === null || age > maxAgeMs;
}

/** True when flow SLO metrics are fresh enough to justify red breach tiles. */
export function flowSloTrustworthy(
  at: string | null | undefined,
  nowMs = Date.now()
): boolean {
  return !isSnapshotStale(at, nowMs);
}

/** Stage regressions and red tiles require fresh summary + non-failed collector. */
export function stageSummaryTrustworthy(
  at: string | null | undefined,
  collectionStatus:
    | 'complete'
    | 'partial'
    | 'failed'
    | 'core-only'
    | null
    | undefined,
  nowMs = Date.now()
): boolean {
  if (isSnapshotStale(at, nowMs)) return false;
  return collectionStatus !== 'failed';
}
