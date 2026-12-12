export const IN_FLIGHT_RUN_STATUSES = Object.freeze([
  'queued',
  'in_progress',
  'waiting',
  'requested',
  'pending',
]);

export const SUPERSEDE_DEFER_REASONS = Object.freeze({
  supersedingRunInFlight: 'superseding_run_in_flight',
  noSupersedingRunInFlight: 'no_superseding_run_in_flight',
  inFlightCheckUnavailable: 'in_flight_check_unavailable',
  inFlightCheckFailed: 'in_flight_check_failed',
});

/** Every commit id this contract accepts: a full lowercase git SHA. */
export const SHA_PATTERN = /^[0-9a-f]{40}$/;
/** One deadline bounds a live bind read and every supersede evidence read. */
export const LIVE_BIND_FETCH_TIMEOUT_MS = 15_000;

export function exactSha(value) {
  return typeof value === 'string' && SHA_PATTERN.test(value) ? value : null;
}
