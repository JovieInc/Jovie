/**
 * Post a JSON payload with sendBeacon when possible, falling back to a
 * keepalive fetch for browsers that do not support or reject the beacon.
 *
 * JOV-6585 fail-open contract: the transport is fire-and-forget and never
 * throws — an absent collector (no sendBeacon, no fetch), a blocked network,
 * a 429/500 response, or a hanging request all degrade to `false`. Callers on
 * the primary navigation/listening/capture paths must never await this.
 */
function notifyBeaconFailure(reason: unknown, onError?: () => void): void {
  // Network, CSP, and sandbox failures are Error instances. Any other
  // rejection value is still a failed send. Either way the caller continues.
  const detail = reason instanceof Error ? reason.name : typeof reason;
  if (detail.length > 0) onError?.();
}

export function postJsonBeacon(
  endpoint: string,
  payload: unknown,
  onError?: () => void
): boolean {
  const body = JSON.stringify(payload);
  // sendBeacon cannot suppress the same-origin Referer on private links.
  const omitReferrer = new URLSearchParams(globalThis.location?.search).has(
    'key'
  );
  const canSendBeacon =
    !omitReferrer &&
    typeof navigator !== 'undefined' &&
    typeof navigator.sendBeacon === 'function';

  if (canSendBeacon) {
    const blob = new Blob([body], { type: 'application/json' });
    const sent = navigator.sendBeacon(endpoint, blob);
    if (sent) return true;
  }

  if (typeof fetch !== 'function') {
    // Absent transport: drop the event instead of breaking the caller.
    onError?.();
    return false;
  }

  // A synchronous fetch throw (CSP connect-src, sandboxed document) rejects
  // this chain the same way a network failure does. There is no try around
  // the promise: the caller returns before either settlement.
  void Promise.resolve()
    .then(() =>
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        ...(omitReferrer ? { referrerPolicy: 'no-referrer' as const } : {}),
      })
    )
    .catch((reason: unknown) => {
      notifyBeaconFailure(reason, onError);
    });

  return false;
}
