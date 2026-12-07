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
