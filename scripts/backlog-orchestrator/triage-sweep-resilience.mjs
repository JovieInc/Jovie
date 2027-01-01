/**
 * Bounded retry and shared-credential cooldown deferral helpers for Linear
 * Triage catch-up sweeps (JOV-15133).
 */

import * as linear from './linear-client.mjs';

/**
 * One bounded retry on a transient Summer 5xx or client AbortSignal.timeout
 * (`TimeoutError`); caller aborts (`AbortError`), 4xx including retired 410,
 * and non-timeout network failures fail immediately. Never escalates to
 * another provider or writer.
 */
export async function requestBoundedAssessment(
  delivery,
  summer,
  waitForUnavailableRetry = undefined
) {
  try {
    return await summer(delivery);
  } catch (error) {
    const message = String(error?.message ?? '');
    const isTimeout = error?.name === 'TimeoutError';
    if (!isTimeout && !/^summer-triage-assessment-http-5\d\d$/.test(message))
      throw error;
    if (isTimeout || message === 'summer-triage-assessment-http-503')
      await waitForUnavailableRetry?.();
    return summer(delivery);
  }
}

export function deferredTriageSweep(cooldown, inventoryObserved) {
  return {
    status: 'deferred',
    reason: 'RATE_LIMITED',
    resetAt: cooldown.resetAt,
    retryAt: cooldown.retryAt,
    inventoryObserved,
  };
}

/**
 * Convert a failed catch-up sweep into its receipt: an active shared-credential
 * cooldown defers exactly like the remediator path (status deferred, reason
 * RATE_LIMITED, retryAt) instead of failing the whole Fleet Gate Refresh job;
 * every other error — auth, schema, non-rate-limit transport — rethrows and
 * keeps failing the sweep. No budget, threshold, or cooldown is touched.
 */
export function triageSweepReceiptForError(error) {
  const cooldown = linear.activeLinearCooldown(error);
  if (!cooldown) throw error;
  return {
    schema: 'linear-triage-catch-up/v1',
    observedAt: new Date().toISOString(),
    triageSweep: deferredTriageSweep(cooldown, false),
    issueCount: 0,
    assessed: 0,
    deferred: 0,
    failed: 0,
    blocked: 0,
    providerBlocked: 0,
    wakeSymphony: false,
    results: [],
  };
}
