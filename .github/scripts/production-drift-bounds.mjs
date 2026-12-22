// Tim (JOV-17681): production drift alerts on absolute bounds, not only on a
// trailing p95 that grows whenever releases stall (it read 35163s on
// 2026-12-19). Production is stale once it is more than an hour behind main,
// or more than five merges behind for half an hour.
export const DRIFT_ALERT_MAX_SECONDS = 3600;
export const DRIFT_ALERT_MAX_COMMITS = 5;
export const DRIFT_ALERT_COMMIT_AGE_SECONDS = 1800;

/**
 * The measured limit may tighten the hour but never loosen it. An invalid
 * limit passes through unchanged so arrival evidence stays unknown.
 */
export function driftBoundSeconds(staleAfterSeconds) {
  return Number.isFinite(staleAfterSeconds) && staleAfterSeconds > 0
    ? Math.min(staleAfterSeconds, DRIFT_ALERT_MAX_SECONDS)
    : staleAfterSeconds;
}

export function isDriftStale({ ageSeconds, commits, boundSeconds }) {
  return (
    ageSeconds >= boundSeconds ||
    (commits > DRIFT_ALERT_MAX_COMMITS &&
      ageSeconds >= DRIFT_ALERT_COMMIT_AGE_SECONDS)
  );
}
