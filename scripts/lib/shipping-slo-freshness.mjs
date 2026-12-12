/**
 * Freshness contract for the published shipping-SLO snapshot.
 *
 * The snapshot is replaced once per scheduled run, so it cannot restate its own
 * age: a cancelled run writes nothing and the previous file simply keeps
 * reporting as if it were today's data. This block carries the contract instead.
 * Any reader comparing `now` to `collectedAt` (or `expiresAt`) tells a live
 * collector from a cancelled one.
 *
 * Visibility only — nothing gates on these fields.
 */

export const SNAPSHOT_CADENCE_SECONDS = 24 * 60 * 60;
export const SNAPSHOT_STALE_AFTER_SECONDS = 30 * 60 * 60;

/**
 * When the snapshot was collected, when a reader should call it stale, how old
 * the snapshot it replaced was, and whether this run collected every source.
 * Unmeasured is null, never 0.
 */
export function buildSnapshotFreshness({
  collectedAt,
  previousCollectedAt = null,
  collectionId = null,
  event = null,
  unavailableSources = [],
}) {
  const atMs = Date.parse(collectedAt ?? '');
  const previousMs = Date.parse(previousCollectedAt ?? '');
  const measured = Number.isFinite(atMs);
  const gapSeconds =
    measured && Number.isFinite(previousMs) && previousMs <= atMs
      ? Math.round((atMs - previousMs) / 1000)
      : null;
  return {
    collectedAt: measured ? new Date(atMs).toISOString() : null,
    expiresAt: measured
      ? new Date(atMs + SNAPSHOT_STALE_AFTER_SECONDS * 1000).toISOString()
      : null,
    cadenceSeconds: SNAPSHOT_CADENCE_SECONDS,
    staleAfterSeconds: SNAPSHOT_STALE_AFTER_SECONDS,
    previousCollectedAt: Number.isFinite(previousMs)
      ? new Date(previousMs).toISOString()
      : null,
    gapSeconds,
    // A gap past staleAfter means at least one scheduled run published
    // nothing; the whole-day count is a lower bound because the schedule,
    // not the gap, decides which run was due.
    gapExceededStaleAfter:
      gapSeconds === null ? null : gapSeconds > SNAPSHOT_STALE_AFTER_SECONDS,
    missedCollections:
      gapSeconds === null
        ? null
        : Math.max(0, Math.round(gapSeconds / SNAPSHOT_CADENCE_SECONDS) - 1),
    collection: {
      status: unavailableSources.length ? 'partial' : 'collected',
      unavailableSources: [...unavailableSources],
      collectionId: collectionId ?? null,
      event: event ?? null,
    },
  };
}
